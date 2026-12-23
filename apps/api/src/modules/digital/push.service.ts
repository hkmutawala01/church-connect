import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import {
  type Db,
  deviceTokens,
  members,
  runAsPlatform,
  runAsTenant,
  runWithContext,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';
import { PUSH_RELAY, type ExpoPushMessage, type PushRelay, type PushRelayResult } from './push-relay';

export interface DeviceRegistration {
  platform: 'ios' | 'android' | 'web';
  token: string;
  appVersion?: string;
}

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface DeviceRow {
  id: string;
  platform: string;
  token: string;
  appVersion: string | null;
  createdAt: string;
}

/**
 * Device push notifications (R2c): token registry + Expo relay.
 *
 * Security model:
 *   - Tokens are registered by their owner (RLS: user_id = app_user_id()).
 *   - Pushes carry title + body only — no confidential record content.
 *   - Dead tokens reported by the provider are purged (platform context —
 *     exactly what the device_tokens RLS policy grants it for).
 *   - The relay is injectable (PUSH_RELAY) so tests and future FCM/APNs
 *     adapters replace the network boundary, not the bookkeeping.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(PUSH_RELAY) private readonly relay: PushRelay,
    private readonly audit: AuditService,
  ) {}

  // ── Device registry (member self-service) ─────────────────────────────

  /** Upserts the caller's device token; re-registration must be idempotent. */
  async registerDevice(userId: string, tenantId: string, input: DeviceRegistration): Promise<DeviceRow> {
    return runWithContext(this.db, { userId, tenantId }, async (tx) => {
      const existing = await tx
        .select()
        .from(deviceTokens)
        .where(eq(deviceTokens.token, input.token))
        .limit(1);

      if (existing.length > 0) {
        // RLS admits tenant-mates to each other's device rows — ownership is
        // a business rule the policy cannot express. A token never moves
        // between accounts silently.
        if (existing[0].userId !== userId) {
          throw new ConflictException('This device is already registered to another account.');
        }
        const [row] = await tx
          .update(deviceTokens)
          .set({ platform: input.platform, appVersion: input.appVersion ?? null, tenantId })
          .where(eq(deviceTokens.id, existing[0].id))
          .returning({ id: deviceTokens.id, platform: deviceTokens.platform, token: deviceTokens.token, appVersion: deviceTokens.appVersion, createdAt: deviceTokens.createdAt });
        return this.toDeviceRow(row);
      }

      // RLS hides other users' rows — a unique-violation here means the token
      // belongs to a DIFFERENT account (a reused device token), which we
      // refuse rather than silently take over.
      try {
        const [row] = await tx
          .insert(deviceTokens)
          .values({ userId, tenantId, platform: input.platform, token: input.token, appVersion: input.appVersion ?? null })
          .returning({ id: deviceTokens.id, platform: deviceTokens.platform, token: deviceTokens.token, appVersion: deviceTokens.appVersion, createdAt: deviceTokens.createdAt });
        return this.toDeviceRow(row);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException('This device is already registered to another account.');
        }
        throw error;
      }
    });
  }

  async listDevices(userId: string): Promise<DeviceRow[]> {
    const rows = await runWithContext(this.db, { userId }, (tx) =>
      tx
        .select({
          id: deviceTokens.id,
          platform: deviceTokens.platform,
          token: deviceTokens.token,
          appVersion: deviceTokens.appVersion,
          createdAt: deviceTokens.createdAt,
        })
        .from(deviceTokens)
        .where(eq(deviceTokens.userId, userId)),
    );
    return rows.map((row) => this.toDeviceRow(row));
  }

  async removeDevice(userId: string, deviceId: string): Promise<void> {
    const deleted = await runWithContext(this.db, { userId }, (tx) =>
      tx
        .delete(deviceTokens)
        .where(and(eq(deviceTokens.id, deviceId), eq(deviceTokens.userId, userId)))
        .returning({ id: deviceTokens.id }),
    );
    if (deleted.length === 0) throw new NotFoundException('Device not found.');
  }

  // ── Delivery ────────────────────────────────────────────────────────────

  /**
   * Pushes to every registered device of the given USERS (a user may have
   * several; a device may be registered from any tenant — the device is the
   * user's, the tenant branding travels in the title/body). Best-effort:
   * failures never bubble into the caller's in-app fan-out.
   */
  async deliverToUsers(userIds: string[], payload: PushPayload): Promise<PushRelayResult & { recipients: number }> {
    if (userIds.length === 0) {
      return { delivered: 0, skipped: 0, invalidTokens: [], relay: 'unconfigured', recipients: 0 };
    }
    // Platform context: delivery fans out across users, and the device_tokens
    // RLS policy explicitly grants the platform role for this read. An empty
    // context would hide every row behind RLS and silently drop all pushes.
    const tokenRows = await runWithContext(this.db, { platform: true }, async (tx) =>
      tx
        .select({ token: deviceTokens.token })
        .from(deviceTokens)
        .where(and(inArray(deviceTokens.userId, userIds), isNotNull(deviceTokens.token))),
    );
    if (tokenRows.length === 0) {
      return { delivered: 0, skipped: 0, invalidTokens: [], relay: 'unconfigured', recipients: 0 };
    }

    const messages: ExpoPushMessage[] = tokenRows.map((row) => ({
      to: row.token,
      title: payload.title,
      body: payload.body,
      data: payload.data,
      sound: 'default',
    }));

    const result = await this.relay(messages);
    if (result.invalidTokens.length > 0) {
      await this.purgeTokens(result.invalidTokens);
    }

    this.logger.log(
      `push "${payload.title.slice(0, 40)}": ${result.delivered} delivered, ${result.skipped} skipped, ` +
        `${result.invalidTokens.length} purged (${result.relay})`,
    );
    await this.audit
      .record({
        action: 'comms.push_relay',
        resourceType: 'push',
        metadata: {
          recipients: tokenRows.length,
          delivered: result.delivered,
          skipped: result.skipped,
          purged: result.invalidTokens.length,
          relay: result.relay,
        },
      })
      .catch(() => undefined);
    return { ...result, recipients: tokenRows.length };
  }

  /** Resolves member ids → app users, then delivers (campaigns/automations). */
  async deliverToMembers(
    tenantId: string,
    memberIds: string[],
    payload: PushPayload,
  ): Promise<PushRelayResult & { recipients: number }> {
    if (memberIds.length === 0) {
      return { delivered: 0, skipped: 0, invalidTokens: [], relay: 'unconfigured', recipients: 0 };
    }
    const userIds = await runAsTenant(this.db, tenantId, (tx) =>
      tx
        .select({ userId: members.userId })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), inArray(members.id, memberIds), isNotNull(members.userId))),
    );
    return this.deliverToUsers(
      userIds.map((row) => row.userId).filter((id): id is string => Boolean(id)),
      payload,
    );
  }

  /**
   * Removes tokens the provider reported dead. Runs in platform context —
   * the tokens may belong to any user, and the device_tokens RLS policy
   * explicitly admits the platform role for this maintenance action.
   */
  private async purgeTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    await runAsPlatform(this.db, (tx) =>
      tx.delete(deviceTokens).where(inArray(deviceTokens.token, tokens)),
    );
  }

  private toDeviceRow(row: {
    id: string;
    platform: string;
    token: string;
    appVersion: string | null;
    createdAt: Date | string;
  }): DeviceRow {
    return {
      id: row.id,
      platform: row.platform,
      token: row.token,
      appVersion: row.appVersion,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    };
  }
}
