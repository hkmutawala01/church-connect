/**
 * C6 (audit 1): every church gets its OWN M-Pesa paybill.
 *
 * Credentials are stored per tenant, AES-256-GCM encrypted with
 * ENCRYPTION_KEY — a database dump must not yield Daraja secrets. The
 * read-back API is MASKED (never returns secrets). MpesaService resolves
 * the tenant's client for each payment; deployments without tenant
 * credentials fall back to the global environment configuration.
 */
import { ForbiddenException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { tenantMpesaSettings, tenantMemberships, users, runAsTenant, type Db, type DbOrTx } from '@church-connect/database';
import { decryptContent, encryptContent, DEVELOPMENT_ENCRYPTION_KEY } from '@church-connect/auth';
import { DB } from '../../common/tokens';
import { MailService } from '../../common/mail.service';
import { DarajaClient } from './daraja.client';

export interface TenantMpesaSettingsInput {
  environment: 'sandbox' | 'production';
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  initiatorName?: string;
  securityCredential?: string;
  shortcode: string;
}

@Injectable()
export class MpesaSettingsService {
  private readonly cache = new Map<string, { client: DarajaClient; signature: string }>();

  constructor(@Inject(DB) private readonly db: Db, private readonly mail: MailService) {}

  private get encryptionKey(): string {
    return process.env.ENCRYPTION_KEY ?? DEVELOPMENT_ENCRYPTION_KEY;
  }

  /** Store (upsert) the tenant's credentials — secrets encrypted at rest. */
  async save(tenantId: string, userId: string, input: TenantMpesaSettingsInput) {
    const [membership] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx.select({ isOwner: tenantMemberships.isOwner })
        .from(tenantMemberships)
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.userId, userId)))
        .limit(1),
    userId);
    if (!membership?.isOwner) throw new ForbiddenException('Only the church owner may change the M-Pesa receiving account.');
    this.mail.assertConfiguredForProduction();
    const callbackBaseUrl = this.serverCallbackBaseUrl();
    const key = this.encryptionKey;
    await runAsTenant(this.db, tenantId, async (tx) => {
      await tx
        .insert(tenantMpesaSettings)
        .values({
          tenantId,
          environment: input.environment,
          consumerKeyEncrypted: encryptContent(input.consumerKey, key),
          consumerSecretEncrypted: encryptContent(input.consumerSecret, key),
          passkeyEncrypted: encryptContent(input.passkey, key),
          initiatorNameEncrypted: input.initiatorName ? encryptContent(input.initiatorName, key) : null,
          securityCredentialEncrypted: input.securityCredential ? encryptContent(input.securityCredential, key) : null,
          shortcode: input.shortcode,
          callbackBaseUrl,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: tenantMpesaSettings.tenantId,
          set: {
            environment: input.environment,
            consumerKeyEncrypted: encryptContent(input.consumerKey, key),
            consumerSecretEncrypted: encryptContent(input.consumerSecret, key),
            passkeyEncrypted: encryptContent(input.passkey, key),
            initiatorNameEncrypted: input.initiatorName ? encryptContent(input.initiatorName, key) : null,
            securityCredentialEncrypted: input.securityCredential ? encryptContent(input.securityCredential, key) : null,
            shortcode: input.shortcode,
            callbackBaseUrl,
            updatedAt: new Date(),
          },
        });
    }, userId);
    this.cache.delete(tenantId);
    const owner = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ email: users.email })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.isOwner, true)))
        .limit(1);
      return row;
    }, userId);
    if (owner?.email) {
      await this.mail.send({
        to: owner.email,
        subject: 'Your church M-Pesa receiving settings changed',
        text: `The M-Pesa receiving settings for your church were changed. Shortcode: ${input.shortcode}. If you did not make this change, contact your platform administrator immediately.`,
        html: `<p>The M-Pesa receiving settings for your church were changed.</p><p>Shortcode: ${input.shortcode}</p><p>If you did not make this change, contact your platform administrator immediately.</p>`,
      });
    }
    return this.view(tenantId, userId);
  }

  private serverCallbackBaseUrl(): string {
    const raw = process.env.MPESA_CALLBACK_BASE_URL ?? (process.env.NODE_ENV === 'production' ? '' : 'https://api.church.example');
    if (!raw) throw new ServiceUnavailableException('MPESA_CALLBACK_BASE_URL must be configured before saving tenant M-Pesa settings.');
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ServiceUnavailableException('MPESA_CALLBACK_BASE_URL is invalid.');
    }
    if ((process.env.NODE_ENV === 'production' && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
      throw new ServiceUnavailableException('MPESA_CALLBACK_BASE_URL must be a fixed HTTPS API URL in production.');
    }
    return url.toString().replace(/\/+$/, '');
  }

  /** Masked read-back — secrets are never returned by the API. */
  async view(tenantId: string, userId: string) {
    const row = await runAsTenant(this.db, tenantId, async (tx: DbOrTx) => {
      const [r] = await tx
        .select()
        .from(tenantMpesaSettings)
        .where(eq(tenantMpesaSettings.tenantId, tenantId))
        .limit(1);
      return r ?? null;
    }, userId);
    if (!row) return { configured: false as const };
    return {
      configured: true as const,
      environment: row.environment,
      shortcode: row.shortcode,
      callbackBaseUrl: this.serverCallbackBaseUrl(),
      updatedAt: row.updatedAt.toISOString(),
      consumerKeyMasked: '••••' + (await this.peek(row.consumerKeyEncrypted)).slice(-4),
      secrets: 'stored encrypted (AES-256-GCM) — not returned',
    };
  }

  private async peek(encrypted: string): Promise<string> {
    try {
      return decryptContent(encrypted, this.encryptionKey);
    } catch {
      return '????';
    }
  }

  /**
   * Resolve the tenant's Daraja client (cached). Returns null when this
   * church has no credentials of its own — the caller falls back to the
   * deployment-level configuration.
   */
  async resolve(tenantId: string): Promise<DarajaClient | null> {
    const row = await runAsTenant(this.db, tenantId, async (tx: DbOrTx) => {
      const [r] = await tx
        .select()
        .from(tenantMpesaSettings)
        .where(and(eq(tenantMpesaSettings.tenantId, tenantId)))
        .limit(1);
      return r ?? null;
    });
    if (!row) return null;
    const signature = `${row.updatedAt?.toISOString() ?? ''}|${row.shortcode}`;
    const cached = this.cache.get(tenantId);
    if (cached && cached.signature === signature) return cached.client;
    const client = new DarajaClient({
      environment: row.environment === 'production' ? 'production' : 'sandbox',
      consumerKey: decryptContent(row.consumerKeyEncrypted, this.encryptionKey),
      consumerSecret: decryptContent(row.consumerSecretEncrypted, this.encryptionKey),
      passkey: decryptContent(row.passkeyEncrypted, this.encryptionKey),
      initiatorName: row.initiatorNameEncrypted ? decryptContent(row.initiatorNameEncrypted, this.encryptionKey) : undefined,
      securityCredential: row.securityCredentialEncrypted ? decryptContent(row.securityCredentialEncrypted, this.encryptionKey) : undefined,
      shortcode: row.shortcode,
      callbackBaseUrl: this.serverCallbackBaseUrl(),
    });
    this.cache.set(tenantId, { client, signature });
    return client;
  }
}
