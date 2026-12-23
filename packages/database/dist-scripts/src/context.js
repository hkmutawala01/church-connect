"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runWithContext = runWithContext;
exports.runAsTenant = runAsTenant;
exports.runAsPlatform = runAsPlatform;
exports.runAsPublic = runAsPublic;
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
const drizzle_orm_1 = require("drizzle-orm");
async function runWithContext(db, ctx, fn) {
    return db.transaction(async (tx) => {
        if (ctx.userId) {
            await tx.execute((0, drizzle_orm_1.sql) `SELECT set_config('app.user_id', ${ctx.userId}, true)`);
        }
        if (ctx.tenantId) {
            await tx.execute((0, drizzle_orm_1.sql) `SELECT set_config('app.tenant_id', ${ctx.tenantId}, true)`);
        }
        if (ctx.platform) {
            await tx.execute((0, drizzle_orm_1.sql) `SELECT set_config('app.platform', 'on', true)`);
        }
        if (ctx.public) {
            await tx.execute((0, drizzle_orm_1.sql) `SELECT set_config('app.public', 'on', true)`);
        }
        if (ctx.worker) {
            await tx.execute((0, drizzle_orm_1.sql) `SELECT set_config('app.worker', 'on', true)`);
        }
        return fn(tx);
    });
}
/** Shorthand: tenant context for a church user. */
function runAsTenant(db, tenantId, fn, userId) {
    return runWithContext(db, { tenantId, userId }, fn);
}
/** Shorthand: platform operator context (no tenant scope). */
function runAsPlatform(db, fn, userId) {
    return runWithContext(db, { platform: true, userId }, fn);
}
/** Shorthand: public context for the anonymous website / directory. */
function runAsPublic(db, fn) {
    return runWithContext(db, { public: true }, fn);
}
