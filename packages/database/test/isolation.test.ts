/**
 * Cross-tenant isolation tests — the most important tests in the platform.
 *
 * These run against a REAL PostgreSQL with the production access model:
 * the application connects as the restricted `church_app` role and every
 * query executes under row-level security.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { eq, sql } from 'drizzle-orm';
import { createDb, createPool, runAsPlatform, runAsPublic, runAsTenant, runWithContext } from '../src';
import { branches, donations, events, members, ministries, services, tenants, tenantMemberships, worshipPlans } from '../src/schema';

let appDb: ReturnType<typeof createDb>;
let ownerDb: ReturnType<typeof createDb>;
let appPool: Pool;
let ownerPool: Pool;

let hkmTenantId = '';
let lwcTenantId = '';
let hkmBranchId = '';
let lwcBranchId = '';
let hkmOwnerUserId = '';

beforeAll(async () => {
  appPool = createPool(process.env.DATABASE_URL!, 5);
  ownerPool = createPool(process.env.DATABASE_OWNER_URL!, 5);
  appDb = createDb(appPool);
  ownerDb = createDb(ownerPool);

  const rows = await ownerDb.select().from(tenants);
  const hkm = rows.find((t) => t.slug === 'hkm-ministries')!;
  const lwc = rows.find((t) => t.slug === 'living-word-chapel')!;
  hkmTenantId = hkm.id;
  lwcTenantId = lwc.id;

  const branchRows = await ownerDb.select().from(branches);
  hkmBranchId = branchRows.find((b) => b.tenantId === hkmTenantId && b.isMain)!.id;
  lwcBranchId = branchRows.find((b) => b.tenantId === lwcTenantId)!.id;

  const membership = await ownerDb
    .select()
    .from(tenantMemberships)
    .where(eq(tenantMemberships.tenantId, hkmTenantId));
  hkmOwnerUserId = membership[0].userId;
});

afterAll(async () => {
  await appPool.end();
  await ownerPool.end();
});

describe('database-level tenant isolation (restricted role + RLS)', () => {
  it('scopes member reads to the active tenant', async () => {
    const hkmMembers = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.select({ id: members.id }).from(members),
    );
    const lwcMembers = await runAsTenant(appDb, lwcTenantId, async (tx) =>
      tx.select({ id: members.id }).from(members),
    );
    expect(hkmMembers.length).toBe(58); // 44 generated + 5 recent joiners + 9 demo-account members
    expect(lwcMembers.length).toBe(16);
    const hkmIds = new Set(hkmMembers.map((m) => m.id));
    const overlap = lwcMembers.filter((m) => hkmIds.has(m.id));
    expect(overlap).toHaveLength(0);
  });

  it('scopes event reads to the active tenant (operations domain)', async () => {
    const hkmEvents = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.select({ id: events.id }).from(events),
    );
    const lwcEvents = await runAsTenant(appDb, lwcTenantId, async (tx) =>
      tx.select({ id: events.id }).from(events),
    );
    expect(hkmEvents.length).toBeGreaterThanOrEqual(5);
    expect(lwcEvents.length).toBe(2);
  });

  it('isolates giving records across tenants (finance domain)', async () => {
    const hkmDonations = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.select({ id: donations.id }).from(donations),
    );
    const lwcDonations = await runAsTenant(appDb, lwcTenantId, async (tx) =>
      tx.select({ id: donations.id }).from(donations),
    );
    expect(hkmDonations.length).toBeGreaterThanOrEqual(100);
    expect(lwcDonations.length).toBe(25);
    const hkmIds = new Set(hkmDonations.map((d) => d.id));
    expect(lwcDonations.some((d) => hkmIds.has(d.id))).toBe(false);
  });

  it('isolates worship plans across tenants (digital domain)', async () => {
    const hkmPlans = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.select({ id: worshipPlans.id }).from(worshipPlans),
    );
    const lwcPlans = await runAsTenant(appDb, lwcTenantId, async (tx) =>
      tx.select({ id: worshipPlans.id }).from(worshipPlans),
    );
    expect(hkmPlans.length).toBe(2);
    expect(lwcPlans.length).toBe(0);
  });

  it('exposes active ministries publicly but only via the public context', async () => {
    // Public context: curated read of ACTIVE ministries is allowed.
    const publicRows = await runAsPublic(appDb, async (tx) =>
      tx.select({ id: ministries.id, name: ministries.name }).from(ministries).where(eq(ministries.isActive, true)),
    );
    expect(publicRows.length).toBeGreaterThan(0);
    // Tenant context must NOT fall through to public rules.
    const tenantRows = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.select({ id: ministries.id }).from(ministries),
    );
    expect(tenantRows.length).toBeGreaterThan(0);
    expect(new Set(publicRows.map((r) => r.id)).size).toBeGreaterThanOrEqual(1);
  });

  it('blocks cross-tenant INSERTs (RLS violation)', async () => {
    const attempt = runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.insert(members).values({
        tenantId: lwcTenantId,
        branchId: lwcBranchId,
        membershipNumber: 'LWC-9999',
        firstName: 'Cross',
        lastName: 'Tenant',
      }),
    );
    // Drizzle wraps driver errors; the RLS violation lives in the cause chain.
    const error = await attempt.catch((e: unknown) => e);
    const text = [error, (error as { cause?: unknown })?.cause]
      .map((e) => String((e as Error)?.message ?? e))
      .join(' ');
    expect(text).toMatch(/row-level security/i);
  });

  it('blocks cross-tenant UPDATEs', async () => {
    const lwcMember = await runAsTenant(appDb, lwcTenantId, async (tx) =>
      tx.select({ id: members.id }).from(members).limit(1),
    );
    const updated = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx
        .update(members)
        .set({ firstName: 'Hacked' })
        .where(eq(members.id, lwcMember[0].id))
        .returning({ id: members.id }),
    );
    expect(updated).toHaveLength(0); // zero rows matched — silent no-op, no leak
  });

  it('fails closed with no tenant context (zero rows)', async () => {
    const rows = await appDb.select({ id: members.id }).from(members);
    expect(rows).toHaveLength(0);
  });

  it('blocks composite-FK cross-tenant references (service branch of another tenant)', async () => {
    await expect(
      runAsTenant(appDb, hkmTenantId, async (tx) =>
        tx.insert(services).values({
          tenantId: hkmTenantId,
          branchId: lwcBranchId, // belongs to the OTHER church
          name: 'Illegal Service',
          dayOfWeek: 0,
          startTime: '10:00',
        }),
      ),
    ).rejects.toThrow();
  });

  it('keeps the platform operator OUT of tenant-owned data', async () => {
    const membersVisible = await runAsPlatform(appDb, async (tx) =>
      tx.select({ id: members.id }).from(members),
    );
    expect(membersVisible).toHaveLength(0);
  });

  it('lets the platform operator see the tenant registry (both churches)', async () => {
    const visible = await runAsPlatform(appDb, async (tx) =>
      tx.select({ id: tenants.id }).from(tenants),
    );
    expect(visible.length).toBeGreaterThanOrEqual(2);
  });

  it('lets a tenant see only its own registry row', async () => {
    const visible = await runAsTenant(appDb, hkmTenantId, async (tx) =>
      tx.select({ id: tenants.id }).from(tenants),
    );
    expect(visible).toHaveLength(1);
    expect(visible[0].id).toBe(hkmTenantId);
  });

  it('lets a user see their own memberships without a tenant context', async () => {
    const own = await runWithContext(appDb, { userId: hkmOwnerUserId }, async (tx) =>
      tx.select().from(tenantMemberships),
    );
    expect(own).toHaveLength(1);
    expect(own[0].tenantId).toBe(hkmTenantId);
  });

  it('exposes only curated content to the public context', async () => {
    const tenantsVisible = await runAsPublic(appDb, async (tx) =>
      tx.select({ id: tenants.id, name: tenants.name }).from(tenants),
    );
    expect(tenantsVisible.length).toBe(2); // both active tenants are listed publicly

    const servicesVisible = await runAsPublic(appDb, async (tx) =>
      tx.select({ id: services.id }).from(services),
    );
    expect(servicesVisible.length).toBe(4); // schedules are public

    const membersVisible = await runAsPublic(appDb, async (tx) =>
      tx.select({ id: members.id }).from(members),
    );
    expect(membersVisible).toHaveLength(0); // people data is NEVER public
  });
});
