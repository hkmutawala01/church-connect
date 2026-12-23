/**
 * Shared domain enumerations.
 *
 * These are the canonical string values stored in the database. They are
 * intentionally plain string unions (not TypeScript `enum`s) so that they
 * serialize cleanly across the API boundary and into PostgreSQL.
 */

export const TENANT_STATUSES = ['pending', 'active', 'suspended'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due', 'cancelled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const USER_STATUSES = ['active', 'deactivated', 'deletion_requested'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['pending', 'active', 'suspended'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const MEMBER_STATUSES = ['visitor', 'regular_attender', 'member', 'inactive', 'transferred'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** ISO weekday index used in the database (0 = Sunday). */
export const WEEKDAY_INDEX: Record<Weekday, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};
