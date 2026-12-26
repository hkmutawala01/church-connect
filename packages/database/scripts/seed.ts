/**
 * Development/demo seed.
 *
 * Creates a complete, coherent demo dataset:
 *   - Two tenants: HKM Ministries (primary demo church) and Living Word
 *     Chapel (second church, proving multi-tenancy).
 *   - Subscription plans, per-tenant roles from the templates, demo users
 *     covering every portal persona, branches, services and members.
 *
 * The seed runs as the OWNER (it must write across tenants); it is
 * deterministic (seeded RNG) and fully replaces previous demo data.
 *
 * HKM Ministries is configured ONLY through this tenant data — nothing about
 * any church is hardcoded in application code.
 */
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../src/client';
import {
  attendanceHeadcounts,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  eventRegistrations,
  events,
  families,
  familyMembers,
  followupActivities,
  groupMembers,
  ministries,
  ministryMembers,
  smallGroups,
  visitorFollowups,
  visitorRecords,
  volunteers,
  branches,
  members,
  permissions as permissionsTable,
  roles as rolesTable,
  rolePermissions,
  services,
  subscriptionPlans,
  tenantMemberships,
  tenants,
  tenantBranding,
  tenantSettings,
  tenantSubscriptions,
  userProfiles,
  userRoles,
  users,
} from '../src/schema';
import {
  PERMISSION_DEFINITIONS,
  ROLE_TEMPLATES,
  TENANT_ROLE_TEMPLATES,
  PLATFORM_ROLE_TEMPLATES,
} from '@church-connect/permissions';
import { hashPassword } from '@church-connect/auth';

/** Deterministic PRNG so every seed run produces identical data. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260101);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const randomPhone = () => `+2547${String(randInt(10, 99))}${String(randInt(1000000, 9999999))}`;
const randomDate = (startYear: number, endYear: number) => {
  const year = randInt(startYear, endYear);
  const month = randInt(1, 12);
  const day = randInt(1, 28);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};
/** Record-creation timestamp matching the joined date (for realistic KPIs). */
const backdated = (dateStr: string) => new Date(`${dateStr}T09:00:00Z`);

const DEMO_PASSWORD = 'Demo!1234';

const MALE_NAMES = ['David', 'Samuel', 'Peter', 'Joseph', 'John', 'James', 'Daniel', 'Michael', 'Paul', 'Simon', 'Stephen', 'Isaac', 'Brian', 'Kevin', 'Dennis', 'Collins', 'Antony', 'Victor', 'Erick', 'Felix'] as const;
const FEMALE_NAMES = ['Mary', 'Grace', 'Faith', 'Esther', 'Sarah', 'Ruth', 'Joyce', 'Ann', 'Lucy', 'Mercy', 'Jane', 'Rose', 'Nancy', 'Carol', 'Tabitha', 'Naomi', 'Rachel', 'Sharon', 'Cynthia', 'Lydia'] as const;
const SURNAMES = ['Mwangi', 'Wanjiru', 'Kamau', 'Otieno', 'Njeri', 'Kimani', 'Achieng', 'Nduta', 'Mutiso', 'Wafula', 'Chebet', 'Kiptoo', 'Omondi', 'Kariuki', 'Maina', 'Okello', 'Wambui', 'Kilonzo', 'Mbugua', 'Njoroge', 'Wanjala', 'Onyango', 'Kipchumba', 'Atieno', 'Nyambura', 'Muthoni', 'Barasa', 'Wekesa', 'Cheruiyot', 'Langat'] as const;

export interface SeedResult {
  hkmTenantId: string;
  lwcTenantId: string;
  demoAccounts: { email: string; name: string; role: string; tenant: string }[];
}

async function truncateAll(db: Db) {
  const result = await db.execute<{ tablename: string }>(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '__policy_migrations'`,
  );
  const names = result.rows.map((r) => `"${r.tablename}"`);
  if (names.length > 0) {
    await db.execute(sql.raw(`TRUNCATE TABLE ${names.join(', ')} RESTART IDENTITY CASCADE`));
  }
}

export async function runSeed(db: Db): Promise<SeedResult> {
  // Keep the destructive guard at the exported entry point too. Callers can
  // import runSeed directly and must not be able to bypass the CLI check.
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Refusing to seed: NODE_ENV=production. The seed truncates all data and plants demo accounts. ' +
        'Use onboard-tenant for real churches.',
    );
  }
  await truncateAll(db);

  // ── 1. Permission catalog ────────────────────────────────────────────────
  const permissionRows = await db
    .insert(permissionsTable)
    .values(
      PERMISSION_DEFINITIONS.map((p) => ({
        key: p.key,
        resource: p.resource,
        action: p.action,
        description: p.description,
      })),
    )
    .returning({ id: permissionsTable.id, key: permissionsTable.key });
  const permissionIdByKey = new Map(permissionRows.map((p) => [p.key, p.id]));

  // ── 2. Subscription plans ────────────────────────────────────────────────
  const planRows = await db
    .insert(subscriptionPlans)
    .values([
      {
        code: 'starter', name: 'Starter', sortOrder: 1,
        description: 'For young congregations getting organised.',
        monthlyPrice: '0', maxMembers: 250, maxBranches: 1,
        features: ['members', 'attendance', 'visitors', 'events', 'public_site'],
      },
      {
        code: 'growth', name: 'Growth', sortOrder: 2,
        description: 'For growing churches with multiple ministries.',
        monthlyPrice: '2500', maxMembers: 1000, maxBranches: 3,
        features: ['starter', 'groups', 'ministries', 'volunteers', 'media', 'comms', 'member_app'],
      },
      {
        code: 'professional', name: 'Professional', sortOrder: 3,
        description: 'The complete platform: finance, pastoral care and discipleship.',
        monthlyPrice: '5000', maxMembers: 5000, maxBranches: 10,
        features: ['growth', 'giving', 'accounting', 'pastoral', 'children', 'discipleship', 'reports'],
      },
      {
        code: 'enterprise', name: 'Enterprise', sortOrder: 4,
        description: 'Dedicated infrastructure, white-label apps and priority support.',
        monthlyPrice: '15000', maxMembers: 100000, maxBranches: 100,
        features: ['professional', 'white_label_app', 'dedicated_infrastructure', 'priority_support', 'api_access'],
      },
    ])
    .returning({ id: subscriptionPlans.id, code: subscriptionPlans.code });
  const planIdByCode = new Map(planRows.map((p) => [p.code, p.id]));

  // ── 3. Tenants ───────────────────────────────────────────────────────────
  const [hkm, lwc] = await db
    .insert(tenants)
    .values([
      {
        name: 'HKM Ministries', slug: 'hkm-ministries', status: 'active',
        timezone: 'Africa/Nairobi', currency: 'KES', country: 'Kenya',
      },
      {
        name: 'Living Word Chapel', slug: 'living-word-chapel', status: 'active',
        timezone: 'Africa/Nairobi', currency: 'KES', country: 'Kenya',
      },
    ])
    .returning({ id: tenants.id, name: tenants.name });

  await db.insert(tenantBranding).values([
    {
      tenantId: hkm.id,
      primaryColor: '#14213D', secondaryColor: '#1D3557', accentColor: '#FCA311',
      theme: { fontHeading: 'Georgia, serif', fontBody: 'system-ui' },
    },
    {
      tenantId: lwc.id,
      primaryColor: '#0F766E', secondaryColor: '#115E59', accentColor: '#F59E0B',
      theme: { fontHeading: 'Georgia, serif', fontBody: 'system-ui' },
    },
  ]);

  await db.insert(tenantSettings).values(([
    {
      tenantId: hkm.id,
      settings: {
        tagline: 'A family transforming lives with the Word of God.',
        about:
          'HKM Ministries is a Christ-centred family church in Nairobi, Kenya. Since our foundation we have existed to raise disciples who love God, serve people and transform communities. We gather every Sunday in Nairobi Central and Ruai, and throughout the week in homes across the city.',
        vision: 'To see every family in our city living the fullness of life in Christ.',
        mission:
          'We make disciples through vibrant worship, sound teaching, authentic fellowship and compassionate outreach to our city and beyond.',
        leadershipIntro:
          'HKM Ministries is led by a team of pastors and elders who shepherd the congregation with transparency and care.',
        leaders: [
          { name: 'Mary Achieng', role: 'Senior Pastor', bio: 'Teaching and vision — guiding the church into the fullness of life in Christ.' },
          { name: 'Samuel Otieno', role: 'Branch Pastor — Ruai', bio: 'Shepherding our Ruai family with pastoral care and discipleship.' },
          { name: 'David Mwangi', role: 'Church Oversight', bio: 'Governance and stewardship across the ministry.' },
        ],
        giving: {
          paybillNumber: '247247',
          accountName: 'HKM MINISTRIES',
          instructions:
            'Use your registered phone number as the account number so your gift is receipted automatically. You can also give to a specific fund in the member app.',
        },
        livestream: {
          url: 'https://youtube.com/@hkm-ministries/live',
          scheduleNote: 'We stream every Sunday from 09:30 EAT.',
        },
        privacyNote:
          'We treat your information as a sacred trust. If you have any question about how your data is handled, speak to any pastor or write to us.',
        contactEmail: 'info@hkm-ministries.example',
        contactPhone: '+254 700 000 001',
        address: 'Mombasa Road, Nairobi, Kenya',
        social: { youtube: 'https://youtube.com/@hkm-ministries', instagram: 'https://instagram.com/hkm.ministries' },
      },
    },
    {
      tenantId: lwc.id,
      settings: {
        tagline: 'Where the Word becomes life.',
        about:
          'Living Word Chapel is a growing congregation in Westlands, Nairobi, devoted to teaching, fellowship and prayer.',
        vision: 'A city renewed by the living Word.',
        mission: 'To teach, equip and send disciples into every sphere of life.',
        leadershipIntro: 'Led by a pastoral team supported by elders and ministry leaders.',
        leaders: [
          { name: 'Joseph Kimani', role: 'Lead Pastor', bio: 'Preaching and teaching ministry.' },
          { name: 'Esther Nduta', role: 'Church Administrator', bio: 'Operations and member care.' },
        ],
        giving: {
          paybillNumber: '522522',
          accountName: 'LIVING WORD CHAPEL',
        },
        livestream: {
          scheduleNote: 'Livestream details are announced in the weekly bulletin.',
        },
        contactEmail: 'hello@living-word.example',
        contactPhone: '+254 700 000 002',
        address: 'Westlands, Nairobi, Kenya',
      },
    },
  ] as never));

  // Backdated subscription starts so the platform revenue trend has real
  // history to chart (HKM on Professional since ~11 months ago, LWC trial
  // since ~2 months ago).
  const monthsAgo = (n: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() - n);
    return d;
  };
  await db.insert(tenantSubscriptions).values([
    {
      tenantId: hkm.id, planId: planIdByCode.get('professional')!, status: 'active',
      createdAt: monthsAgo(11),
      currentPeriodStart: new Date('2026-01-01'), currentPeriodEnd: new Date('2026-12-31'),
    },
    {
      tenantId: lwc.id, planId: planIdByCode.get('growth')!, status: 'trialing',
      createdAt: monthsAgo(2),
      currentPeriodStart: new Date('2026-12-01'), currentPeriodEnd: new Date('2027-01-01'),
    },
  ]);

  // ── 3b. Billing history: paid invoices for HKM's last 6 months + the
  // current month (issued) so the platform billing console has real records.
  const { subscriptionInvoices, tenantSubscriptions: tsTable } = await import('../src/schema');
  const [hkmSubscription] = await db
    .select({ id: tsTable.id })
    .from(tsTable)
    .where(eq(tsTable.tenantId, hkm.id))
    .limit(1);
  const [lwcSubscription] = await db
    .select({ id: tsTable.id })
    .from(tsTable)
    .where(eq(tsTable.tenantId, lwc.id))
    .limit(1);
  const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const monthEnd = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const invoiceValues: (typeof subscriptionInvoices.$inferInsert)[] = [];
  let invoiceSeq = 0;
  for (let back = 6; back >= 0; back -= 1) {
    const when = new Date();
    when.setUTCMonth(when.getUTCMonth() - back);
    const periodStart = `${monthKey(when)}-01`;
    invoiceSeq += 1;
    invoiceValues.push({
      tenantId: hkm.id,
      subscriptionId: hkmSubscription.id,
      invoiceNumber: `INV-${monthKey(when)}-${String(invoiceSeq).padStart(4, '0')}`,
      periodStart,
      periodEnd: monthEnd(when),
      amount: '5000.00',
      currency: 'KES',
      status: back === 0 ? 'issued' : 'paid',
      issuedAt: new Date(`${periodStart}T08:00:00Z`),
      paidAt: back === 0 ? null : new Date(`${periodStart}T10:30:00Z`),
    });
  }
  if (lwcSubscription) {
    invoiceValues.push({
      tenantId: lwc.id,
      subscriptionId: lwcSubscription.id,
      invoiceNumber: `INV-${monthKey(new Date())}-${String(invoiceSeq + 1).padStart(4, '0')}`,
      periodStart: `${monthKey(new Date())}-01`,
      periodEnd: monthEnd(new Date()),
      amount: '2500.00',
      currency: 'KES',
      status: 'issued',
    });
  }
  await db.insert(subscriptionInvoices).values(invoiceValues);

  // ── 4. Roles (platform + per-tenant copies of the templates) ────────────
  const roleRows = await db
    .insert(rolesTable)
    .values([
      ...PLATFORM_ROLE_TEMPLATES.map((t) => ({
        tenantId: null, key: t.key, name: t.name, description: t.description, isSystem: true,
      })),
      ...TENANT_ROLE_TEMPLATES.flatMap((t) => [
        { tenantId: hkm.id, key: t.key, name: t.name, description: t.description, isSystem: true },
        { tenantId: lwc.id, key: t.key, name: t.name, description: t.description, isSystem: true },
      ]),
    ])
    .returning({ id: rolesTable.id, tenantId: rolesTable.tenantId, key: rolesTable.key });

  const rolePermissionValues = roleRows.flatMap((role) => {
    const template = ROLE_TEMPLATES.find((t) => t.key === role.key)!;
    return template.permissions.map((permissionKey) => ({
      roleId: role.id,
      permissionId: permissionIdByKey.get(permissionKey)!,
      tenantId: role.tenantId,
    }));
  });
  await db.insert(rolePermissions).values(rolePermissionValues);

  const roleId = (tenantId: string | null, key: string) =>
    roleRows.find((r) => r.tenantId === tenantId && r.key === key)!.id;

  // ── 5. Branches & services ───────────────────────────────────────────────
  const branchRows = await db
    .insert(branches)
    .values([
      { tenantId: hkm.id, name: 'Nairobi Central', code: 'NBO', location: 'Nairobi', address: 'Mombasa Road, Nairobi', isMain: true },
      { tenantId: hkm.id, name: 'Ruai Branch', code: 'RUA', location: 'Ruai, Nairobi', address: 'Kangundo Road, Ruai', isMain: false },
      { tenantId: lwc.id, name: 'Westlands Campus', code: 'WST', location: 'Westlands, Nairobi', address: 'Ring Road, Westlands', isMain: true },
    ])
    .returning({ id: branches.id, tenantId: branches.tenantId, name: branches.name });
  const hkmMain = branchRows.find((b) => b.tenantId === hkm.id && b.name === 'Nairobi Central')!;
  const hkmRuai = branchRows.find((b) => b.tenantId === hkm.id && b.name === 'Ruai Branch')!;
  const lwcMain = branchRows.find((b) => b.tenantId === lwc.id)!;

  const serviceRows = await db.insert(services).values([
    { tenantId: hkm.id, branchId: hkmMain.id, name: 'Sunday Celebration Service', serviceType: 'sunday', dayOfWeek: 0, startTime: '09:30', endTime: '12:00', location: 'Main Auditorium' },
    { tenantId: hkm.id, branchId: hkmMain.id, name: 'Midweek Prayer & Word', serviceType: 'prayer', dayOfWeek: 3, startTime: '18:00', endTime: '19:30', location: 'Prayer Hall' },
    { tenantId: hkm.id, branchId: hkmRuai.id, name: 'Ruai Sunday Service', serviceType: 'sunday', dayOfWeek: 0, startTime: '10:00', endTime: '12:30', location: 'Ruai Sanctuary' },
    { tenantId: lwc.id, branchId: lwcMain.id, name: 'Sunday Gathering', serviceType: 'sunday', dayOfWeek: 0, startTime: '10:00', endTime: '12:30', location: 'Main Hall' },
  ]).returning({ id: services.id, name: services.name, tenantId: services.tenantId });

  // ── 6. Demo users ────────────────────────────────────────────────────────
  interface DemoUserSpec {
    email: string; firstName: string; lastName: string;
    tenantId: string | null; roleKey: string | null; isPlatform?: boolean;
    branchId?: string | null;
  }
  const demoUserSpecs: DemoUserSpec[] = [
    { email: 'platform@churchconnect.dev', firstName: 'Platform', lastName: 'Administrator', tenantId: null, roleKey: 'platform_administrator', isPlatform: true },
    { email: 'owner@hkm.example', firstName: 'David', lastName: 'Mwangi', tenantId: hkm.id, roleKey: 'church_owner', branchId: hkmMain.id },
    { email: 'seniorpastor@hkm.example', firstName: 'Mary', lastName: 'Achieng', tenantId: hkm.id, roleKey: 'senior_pastor', branchId: hkmMain.id },
    { email: 'admin@hkm.example', firstName: 'Grace', lastName: 'Wanjiru', tenantId: hkm.id, roleKey: 'church_administrator', branchId: hkmMain.id },
    { email: 'treasurer@hkm.example', firstName: 'Peter', lastName: 'Kamau', tenantId: hkm.id, roleKey: 'treasurer', branchId: hkmMain.id },
    { email: 'children@hkm.example', firstName: 'Lucy', lastName: 'Wambui', tenantId: hkm.id, roleKey: 'children_ministry_worker', branchId: hkmMain.id },
    { email: 'pastor@hkm.example', firstName: 'Samuel', lastName: 'Otieno', tenantId: hkm.id, roleKey: 'branch_pastor', branchId: hkmRuai.id },
    { email: 'member@hkm.example', firstName: 'Faith', lastName: 'Njeri', tenantId: hkm.id, roleKey: 'member', branchId: hkmMain.id },
    { email: 'owner@livingword.example', firstName: 'Joseph', lastName: 'Kimani', tenantId: lwc.id, roleKey: 'church_owner', branchId: lwcMain.id },
    { email: 'admin@livingword.example', firstName: 'Esther', lastName: 'Nduta', tenantId: lwc.id, roleKey: 'church_administrator', branchId: lwcMain.id },
  ];

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const userRows = await db
    .insert(users)
    .values(
      demoUserSpecs.map((spec) => ({
        email: spec.email,
        passwordHash,
        status: 'active',
        isPlatformUser: spec.isPlatform ?? false,
        isDemo: true,
        emailVerifiedAt: new Date(),
        phone: spec.isPlatform ? null : randomPhone(),
      })),
    )
    .returning({ id: users.id, email: users.email });

  await db.insert(userProfiles).values(
    demoUserSpecs.map((spec, i) => ({
      userId: userRows[i].id,
      firstName: spec.firstName,
      lastName: spec.lastName,
      displayName: `${spec.firstName} ${spec.lastName}`,
      city: 'Nairobi',
      country: 'Kenya',
    })),
  );

  await db.insert(tenantMemberships).values(
    demoUserSpecs
      .map((spec, i) =>
        spec.tenantId
          ? {
              userId: userRows[i].id,
              tenantId: spec.tenantId,
              status: 'active',
              isOwner: spec.roleKey === 'church_owner',
            }
          : null,
      )
      .filter((v): v is NonNullable<typeof v> => v !== null),
  );

  await db.insert(userRoles).values(
    demoUserSpecs
      .map((spec, i) =>
        spec.roleKey
          ? {
              userId: userRows[i].id,
              roleId: roleId(spec.tenantId, spec.roleKey!),
              tenantId: spec.tenantId,
              branchId: spec.roleKey === 'branch_pastor' ? (spec.branchId ?? null) : null,
            }
          : null,
      )
      .filter((v): v is NonNullable<typeof v> => v !== null),
  );

  // ── 7. Members ───────────────────────────────────────────────────────────
    const hkmSpecs = demoUserSpecs.filter((s) => s.email.includes('hkm'));
  const hkmMemberValues: (typeof members.$inferInsert)[] = [];
  let hkmNumber = 0;
  for (const spec of hkmSpecs) {
    hkmNumber += 1;
    hkmMemberValues.push({
      tenantId: hkm.id,
      branchId: spec.branchId ?? hkmMain.id,
      userId: userRows[demoUserSpecs.indexOf(spec)].id,
      membershipNumber: `HKM-${String(hkmNumber).padStart(4, '0')}`,
      firstName: spec.firstName,
      lastName: spec.lastName,
      gender: ['Mary', 'Grace', 'Faith'].includes(spec.firstName) ? 'female' : 'male',
      phone: randomPhone(),
      email: spec.email,
      joinedAt: randomDate(2012, 2019),
      status: 'member',
      createdAt: backdated(randomDate(2012, 2019)),
    });
  }
  const HKM_EXTRA = 38;
  // A couple of genuinely recent joiners so “new members / new visitors”
  // KPIs have something honest to show.
  const recentJoinerCount = 5;
  const todayStr = new Date().toISOString().slice(0, 10);
  const daysAgoDate = (days: number) => {
    const d = new Date(Date.now() - days * 86400000);
    return d.toISOString().slice(0, 10);
  };
  for (let i = 0; i < HKM_EXTRA; i++) {
    hkmNumber += 1;
    const gender = rand() < 0.5 ? 'male' : 'female';
    const firstName = gender === 'male' ? pick(MALE_NAMES) : pick(FEMALE_NAMES);
    const lastName = pick(SURNAMES);
    const roll = rand();
    const status = roll < 0.78 ? 'member' : roll < 0.88 ? 'regular_attender' : roll < 0.96 ? 'visitor' : 'inactive';
    const joinedAt = randomDate(2013, 2026);
    hkmMemberValues.push({
      tenantId: hkm.id,
      branchId: rand() < 0.72 ? hkmMain.id : hkmRuai.id,
      membershipNumber: `HKM-${String(hkmNumber).padStart(4, '0')}`,
      firstName,
      lastName,
      gender,
      phone: randomPhone(),
      email: rand() < 0.6 ? `${firstName.toLowerCase()}.${lastName.toLowerCase()}${randInt(1, 99)}@example.com` : null,
      joinedAt,
      createdAt: backdated(joinedAt),
      status,
    });
  }
  for (let i = 0; i < recentJoinerCount; i++) {
    hkmNumber += 1;
    const gender = rand() < 0.5 ? 'male' : 'female';
    const firstName = gender === 'male' ? pick(MALE_NAMES) : pick(FEMALE_NAMES);
    const lastName = pick(SURNAMES);
    // Two joiners sit in the PREVIOUS 30-day window so the "new members"
    // KPI has a real comparison base for its delta.
    const joinedAt = daysAgoDate(i < 2 ? randInt(35, 55) : randInt(3, 25));
    hkmMemberValues.push({
      tenantId: hkm.id,
      branchId: rand() < 0.72 ? hkmMain.id : hkmRuai.id,
      membershipNumber: `HKM-${String(hkmNumber).padStart(4, '0')}`,
      firstName,
      lastName,
      gender,
      phone: randomPhone(),
      email: rand() < 0.6 ? `${firstName.toLowerCase()}.${lastName.toLowerCase()}${randInt(1, 99)}@example.com` : null,
      joinedAt,
      createdAt: backdated(joinedAt),
      status: i === 2 ? 'visitor' : i === 3 ? 'visitor' : 'member',
      notes: i >= 2 ? 'Recent visitor — connected via Sunday service.' : null,
    });
  }
  void todayStr;

  const lwcSpecs = demoUserSpecs.filter((s) => s.email.includes('livingword'));
  const lwcMemberValues: (typeof members.$inferInsert)[] = [];
  let lwcNumber = 0;
  for (const spec of lwcSpecs) {
    lwcNumber += 1;
    lwcMemberValues.push({
      tenantId: lwc.id,
      branchId: lwcMain.id,
      userId: userRows[demoUserSpecs.indexOf(spec)].id,
      membershipNumber: `LWC-${String(lwcNumber).padStart(4, '0')}`,
      firstName: spec.firstName,
      lastName: spec.lastName,
      gender: spec.firstName === 'Esther' ? 'female' : 'male',
      phone: randomPhone(),
      email: spec.email,
      joinedAt: randomDate(2015, 2022),
      status: 'member',
      createdAt: backdated(randomDate(2015, 2022)),
    });
  }
  for (let i = 0; i < 14; i++) {
    lwcNumber += 1;
    const gender = rand() < 0.5 ? 'male' : 'female';
    const firstName = gender === 'male' ? pick(MALE_NAMES) : pick(FEMALE_NAMES);
    const lastName = pick(SURNAMES);
    lwcMemberValues.push({
      tenantId: lwc.id,
      branchId: lwcMain.id,
      membershipNumber: `LWC-${String(lwcNumber).padStart(4, '0')}`,
      firstName,
      lastName,
      gender,
      phone: randomPhone(),
      joinedAt: randomDate(2016, 2026),
      status: rand() < 0.85 ? 'member' : 'visitor',
    });
  }

  const hkmMemberRows = await db
    .insert(members)
    .values(hkmMemberValues)
    .returning({ id: members.id, email: members.email, firstName: members.firstName, lastName: members.lastName, status: members.status, branchId: members.branchId });
  const lwcMemberRows = await db.insert(members).values(lwcMemberValues).returning({ id: members.id, email: members.email, firstName: members.firstName, lastName: members.lastName, status: members.status, branchId: members.branchId });

  // Branch pastors (cross-referenced member records).
  const memberBySpecEmail = new Map(hkmMemberRows.map((r) => [r.email, r.id]));
  const maryMemberId = memberBySpecEmail.get('seniorpastor@hkm.example') ?? null;
  const samuelMemberId = memberBySpecEmail.get('pastor@hkm.example') ?? null;
  await db.execute(sql`
    UPDATE branches SET pastor_member_id = ${maryMemberId}
    WHERE id = ${hkmMain.id}
  `);
  await db.execute(sql`
    UPDATE branches SET pastor_member_id = ${samuelMemberId}
    WHERE id = ${hkmRuai.id}
  `);

  // ── 8. Operations data (families, ministries, groups, events, attendance, visitors)
  const { seedOperations } = await import('./seed-operations');
  await seedOperations(db, {
    hkmTenantId: hkm.id,
    lwcTenantId: lwc.id,
    hkmMembers: hkmMemberRows,
    lwcMembers: lwcMemberRows,
    serviceRows,
  });

  // ── 9. Finance data (funds, donations, ledger, expenses, bank)
  const { seedFinance } = await import('./seed-finance');
  const treasuryMember = hkmMemberRows.find((r) => r.email === 'treasurer@hkm.example');
  await seedFinance(db, {
    hkmTenantId: hkm.id,
    lwcTenantId: lwc.id,
    hkmMemberIds: hkmMemberRows.filter((r) => r.status === 'member').map((r) => r.id),
    hkmTreasuryMemberId: treasuryMember?.id ?? null,
  });

  // ── 10. Pastoral care data (prayer, encrypted cases, welfare, children)
  const { seedCare } = await import('./seed-care');
  const seniorPastorMember = hkmMemberRows.find((r) => r.email === 'seniorpastor@hkm.example');
  const branchPastorMember = hkmMemberRows.find((r) => r.email === 'pastor@hkm.example');
  await seedCare(db, {
    hkmTenantId: hkm.id,
    hkmMemberIds: hkmMemberRows.filter((r) => r.status === 'member').map((r) => r.id),
    hkmPastorMemberIds: [seniorPastorMember?.id, branchPastorMember?.id].filter(
      (id): id is string => Boolean(id),
    ),
  });

  // ── 11. Digital ministry (sermons, discipleship, comms)
  const { seedDigital } = await import('./seed-digital');
  await seedDigital(db, {
    hkmTenantId: hkm.id,
    hkmMemberIds: hkmMemberRows.filter((r) => r.status === 'member').map((r) => r.id),
    hkmSpeakerMemberId: hkmMemberRows.find((r) => r.email === 'seniorpastor@hkm.example')?.id ?? null,
  });

  // ── 12. Seed audit entry ──────────────────────────────────────────────────
  await db.insert(auditLogs).values({
    tenantId: hkm.id,
    action: 'tenant.seeded',
    resourceType: 'tenant',
    resourceId: hkm.id,
    metadata: { source: 'demo seed' },
  });

  return {
    hkmTenantId: hkm.id,
    lwcTenantId: lwc.id,
    demoAccounts: demoUserSpecs.map((spec) => ({
      email: spec.email,
      name: `${spec.firstName} ${spec.lastName}`,
      role: spec.roleKey ?? '—',
      tenant: spec.tenantId === hkm.id ? 'HKM Ministries' : spec.tenantId === lwc.id ? 'Living Word Chapel' : 'Platform',
    })),
  };
}

// ── CLI entry ─────────────────────────────────────────────────────────────
async function main() {
  // Audit round 5, R2: the seed TRUNCATES every table and creates demo
  // accounts with a public password. It must never touch production.
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Refusing to seed: NODE_ENV=production. The seed truncates all data and plants demo accounts. ' +
        'Use onboard-tenant for real churches.',
    );
  }
  const { loadEnv } = await import('./env');
  loadEnv();
  const { loadAppConfig } = await import('@church-connect/config');
  const config = loadAppConfig();
  const { createPool, createDb } = await import('../src/client');
  const pool = createPool(config.databaseOwnerUrl, 1);
  const db = createDb(pool);
  try {
    const result = await runSeed(db);
    console.log('\nSeed complete.\n');
    console.log('Demo accounts (password: Demo!1234):');
    for (const account of result.demoAccounts) {
      console.log(`  ${account.email.padEnd(32)} ${account.role.padEnd(24)} ${account.tenant}`);
    }
    console.log('');
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
