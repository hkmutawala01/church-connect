/**
 * C6 (audit 1): every church gets its OWN M-Pesa paybill.
 *
 * Credentials are stored per tenant, AES-256-GCM encrypted with
 * ENCRYPTION_KEY — a database dump must not yield Daraja secrets. The
 * read-back API is MASKED (never returns secrets). MpesaService resolves
 * the tenant's client for each payment; deployments without tenant
 * credentials fall back to the global environment configuration.
 */
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { tenantMpesaSettings, runAsTenant, type Db, type DbOrTx } from '@church-connect/database';
import { decryptContent, encryptContent, DEVELOPMENT_ENCRYPTION_KEY } from '@church-connect/auth';
import { DB } from '../../common/tokens';
import { DarajaClient } from './daraja.client';

export interface TenantMpesaSettingsInput {
  environment: 'sandbox' | 'production';
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  shortcode: string;
  callbackBaseUrl: string;
}

@Injectable()
export class MpesaSettingsService {
  private readonly cache = new Map<string, { client: DarajaClient; signature: string }>();

  constructor(@Inject(DB) private readonly db: Db) {}

  private get encryptionKey(): string {
    return process.env.ENCRYPTION_KEY ?? DEVELOPMENT_ENCRYPTION_KEY;
  }

  /** Store (upsert) the tenant's credentials — secrets encrypted at rest. */
  async save(tenantId: string, userId: string, input: TenantMpesaSettingsInput) {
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
          shortcode: input.shortcode,
          callbackBaseUrl: input.callbackBaseUrl,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: tenantMpesaSettings.tenantId,
          set: {
            environment: input.environment,
            consumerKeyEncrypted: encryptContent(input.consumerKey, key),
            consumerSecretEncrypted: encryptContent(input.consumerSecret, key),
            passkeyEncrypted: encryptContent(input.passkey, key),
            shortcode: input.shortcode,
            callbackBaseUrl: input.callbackBaseUrl,
            updatedAt: new Date(),
          },
        });
    }, userId);
    this.cache.delete(tenantId);
    return this.view(tenantId, userId);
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
      callbackBaseUrl: row.callbackBaseUrl,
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
      shortcode: row.shortcode,
      callbackBaseUrl: row.callbackBaseUrl,
    });
    this.cache.set(tenantId, { client, signature });
    return client;
  }
}
