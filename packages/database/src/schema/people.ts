/**
 * People & organization domain: branches, members and church services.
 *
 * `members` are church membership records (tenant-owned). `branches` carry a
 * `UNIQUE (id, tenant_id)` key so every branch-referencing table can use a
 * composite foreign key — this makes cross-tenant references impossible at
 * the schema level, not just at the application level.
 */
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './platform';
import { users } from './identity';

export const branches = pgTable(
  'branches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code'),
    location: text('location'),
    address: text('address'),
    isMain: boolean('is_main').notNull().default(false),
    /** FK to members(id) is added by the policy migration (avoids a forward
     * reference in this module); the value is tenant-checked in the service layer. */
    pastorMemberId: uuid('pastor_member_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('branches_tenant_name_uq').on(t.tenantId, t.name),
    // UNIQUE CONSTRAINT (not merely an index) so composite FKs can reference it.
    unique('branches_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const members = pgTable(
  'members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    /** Link to a login identity (optional — not every member has an account). */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    membershipNumber: text('membership_number').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    gender: text('gender'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    joinedAt: date('joined_at', { mode: 'string' }),
    /** visitor | regular_attender | member | inactive | transferred */
    status: text('status').notNull().default('member'),
    photoUrl: text('photo_url'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('members_tenant_number_uq').on(t.tenantId, t.membershipNumber),
    uniqueIndex('members_tenant_user_uq').on(t.tenantId, t.userId),
    index('members_tenant_status_idx').on(t.tenantId, t.status),
    index('members_tenant_name_idx').on(t.tenantId, t.lastName, t.firstName),
    // Composite target for FKs from the operations domain.
    unique('members_id_tenant_uq').on(t.id, t.tenantId),
    // Composite FK: a member's branch must belong to the same tenant.
    foreignKey({
      columns: [t.branchId, t.tenantId],
      foreignColumns: [branches.id, branches.tenantId],
      name: 'members_branch_tenant_fk',
    }),
  ],
);

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    name: text('name').notNull(),
    serviceType: text('service_type').notNull().default('sunday'),
    /** 0 = Sunday … 6 = Saturday */
    dayOfWeek: integer('day_of_week').notNull().default(0),
    startTime: time('start_time').notNull(),
    endTime: time('end_time'),
    location: text('location'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('services_tenant_idx').on(t.tenantId),
    // Composite target for FKs from the operations domain.
    unique('services_id_tenant_uq').on(t.id, t.tenantId),
    // Composite FK: a service's branch must belong to the same tenant.
    foreignKey({
      columns: [t.branchId, t.tenantId],
      foreignColumns: [branches.id, branches.tenantId],
      name: 'services_branch_tenant_fk',
    }),
  ],
);
