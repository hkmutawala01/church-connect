"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.services = exports.members = exports.branches = void 0;
/**
 * People & organization domain: branches, members and church services.
 *
 * `members` are church membership records (tenant-owned). `branches` carry a
 * `UNIQUE (id, tenant_id)` key so every branch-referencing table can use a
 * composite foreign key — this makes cross-tenant references impossible at
 * the schema level, not just at the application level.
 */
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
const identity_1 = require("./identity");
exports.branches = (0, pg_core_1.pgTable)('branches', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    name: (0, pg_core_1.text)('name').notNull(),
    code: (0, pg_core_1.text)('code'),
    location: (0, pg_core_1.text)('location'),
    address: (0, pg_core_1.text)('address'),
    isMain: (0, pg_core_1.boolean)('is_main').notNull().default(false),
    /** FK to members(id) is added by the policy migration (avoids a forward
     * reference in this module); the value is tenant-checked in the service layer. */
    pastorMemberId: (0, pg_core_1.uuid)('pastor_member_id'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('branches_tenant_name_uq').on(t.tenantId, t.name),
    // UNIQUE CONSTRAINT (not merely an index) so composite FKs can reference it.
    (0, pg_core_1.unique)('branches_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.members = (0, pg_core_1.pgTable)('members', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    /** Link to a login identity (optional — not every member has an account). */
    userId: (0, pg_core_1.uuid)('user_id').references(() => identity_1.users.id, { onDelete: 'set null' }),
    membershipNumber: (0, pg_core_1.text)('membership_number').notNull(),
    firstName: (0, pg_core_1.text)('first_name').notNull(),
    lastName: (0, pg_core_1.text)('last_name').notNull(),
    gender: (0, pg_core_1.text)('gender'),
    phone: (0, pg_core_1.text)('phone'),
    email: (0, pg_core_1.text)('email'),
    address: (0, pg_core_1.text)('address'),
    joinedAt: (0, pg_core_1.date)('joined_at', { mode: 'string' }),
    /** visitor | regular_attender | member | inactive | transferred */
    status: (0, pg_core_1.text)('status').notNull().default('member'),
    photoUrl: (0, pg_core_1.text)('photo_url'),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('members_tenant_number_uq').on(t.tenantId, t.membershipNumber),
    (0, pg_core_1.uniqueIndex)('members_tenant_user_uq').on(t.tenantId, t.userId),
    (0, pg_core_1.index)('members_tenant_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.index)('members_tenant_name_idx').on(t.tenantId, t.lastName, t.firstName),
    // Composite target for FKs from the operations domain.
    (0, pg_core_1.unique)('members_id_tenant_uq').on(t.id, t.tenantId),
    // Composite FK: a member's branch must belong to the same tenant.
    (0, pg_core_1.foreignKey)({
        columns: [t.branchId, t.tenantId],
        foreignColumns: [exports.branches.id, exports.branches.tenantId],
        name: 'members_branch_tenant_fk',
    }),
]);
exports.services = (0, pg_core_1.pgTable)('services', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    name: (0, pg_core_1.text)('name').notNull(),
    serviceType: (0, pg_core_1.text)('service_type').notNull().default('sunday'),
    /** 0 = Sunday … 6 = Saturday */
    dayOfWeek: (0, pg_core_1.integer)('day_of_week').notNull().default(0),
    startTime: (0, pg_core_1.time)('start_time').notNull(),
    endTime: (0, pg_core_1.time)('end_time'),
    location: (0, pg_core_1.text)('location'),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('services_tenant_idx').on(t.tenantId),
    // Composite target for FKs from the operations domain.
    (0, pg_core_1.unique)('services_id_tenant_uq').on(t.id, t.tenantId),
    // Composite FK: a service's branch must belong to the same tenant.
    (0, pg_core_1.foreignKey)({
        columns: [t.branchId, t.tenantId],
        foreignColumns: [exports.branches.id, exports.branches.tenantId],
        name: 'services_branch_tenant_fk',
    }),
]);
