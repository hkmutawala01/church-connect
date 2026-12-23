/**
 * Transaction-scoped tenant context — the multi-tenant heart of the platform.
 *
 * Every database operation the API performs runs inside one of these
 * helpers. The context values are ALWAYS derived server-side from verified
 * credentials (JWT subject, verified membership rows) — never from request
 * bodies, headers or query strings.
 *
 * `set_config(..., true)` marks the setting as transaction-local: it reverts
 * when the transaction ends, so a pooled connection can never leak a tenant
 * context into another request.
 */
import { sql } from 'drizzle-orm';
import type { Db, DbOrTx } from './client';

export interface AppContext {
  /** Verified user id (JWT subject). */
  userId?: string;
  /** Verified active tenant. */
  tenantId?: string;
  /** True only for platform staff. */
  platform?: boolean;
  /** True only for the public website / church directory endpoints. Grants
   * SELECT on curated public content (registry, branding, schedule) and
   * nothing else. */
  public?: boolean;
  /** True only for the background job worker claiming due jobs. */
  worker?: boolean;
}

export async function runWithContext<T>(
  db: Db,
  ctx: AppContext,
  fn: (tx: DbOrTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    if (ctx.userId) {
      await tx.execute(sql`SELECT set_config('app.user_id', ${ctx.userId}, true)`);
    }
    if (ctx.tenantId) {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true)`);
    }
    if (ctx.platform) {
      await tx.execute(sql`SELECT set_config('app.platform', 'on', true)`);
    }
    if (ctx.public) {
      await tx.execute(sql`SELECT set_config('app.public', 'on', true)`);
    }
    if (ctx.worker) {
      await tx.execute(sql`SELECT set_config('app.worker', 'on', true)`);
    }
    return fn(tx);
  });
}

/** Shorthand: tenant context for a church user. */
export function runAsTenant<T>(
  db: Db,
  tenantId: string,
  fn: (tx: DbOrTx) => Promise<T>,
  userId?: string,
): Promise<T> {
  return runWithContext(db, { tenantId, userId }, fn);
}

/** Shorthand: platform operator context (no tenant scope). */
export function runAsPlatform<T>(
  db: Db,
  fn: (tx: DbOrTx) => Promise<T>,
  userId?: string,
): Promise<T> {
  return runWithContext(db, { platform: true, userId }, fn);
}

/** Shorthand: public context for the anonymous website / directory. */
export function runAsPublic<T>(db: Db, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
  return runWithContext(db, { public: true }, fn);
}
