/**
 * The platform permission catalog.
 *
 * A permission is `resource:action`. The catalog is the single source of
 * truth: it is seeded into the `permissions` table and every guard, test and
 * role template references these keys.
 *
 * Access domains that hold especially sensitive data (individual giving
 * records, confidential pastoral notes, safeguarding incidents) have their
 * OWN permissions. Holding a broad administrative role never implies them —
 * they must be granted explicitly.
 */

export interface PermissionDefinition {
  key: string;
  resource: string;
  action: string;
  description: string;
}

const def = (resource: string, action: string, description: string): PermissionDefinition => ({
  key: `${resource}:${action}`,
  resource,
  action,
  description,
});

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  // Audit round 5, R2: staff:read complements staff:manage below; both
  // now sync into the permissions table on EVERY migrate.
  def('staff', 'read', 'View the church staff directory'),
  // ── Platform (SaaS operator) ─────────────────────────────────────────
  def('platform:tenants', 'read', 'View the tenant registry and tenant details'),
  def('platform:tenants', 'write', 'Create, approve, suspend and re-activate tenants'),
  def('platform:plans', 'read', 'View subscription plans'),
  def('platform:plans', 'write', 'Create and modify subscription plans'),
  def('platform:subscriptions', 'read', 'View tenant subscriptions'),
  def('platform:subscriptions', 'write', 'Change tenant subscriptions and entitlements'),
  def('platform:users', 'read', 'View platform staff accounts'),
  def('platform:users', 'write', 'Manage platform staff accounts'),
  def('platform:support', 'read', 'View support tickets'),
  def('platform:support', 'write', 'Respond to and close support tickets'),
  def('platform:audit', 'read', 'Read the platform-wide audit log'),
  def('platform:monitoring', 'read', 'View system health and integration monitoring'),

  // ── People ───────────────────────────────────────────────────────────
  def('members', 'read', 'View member records and contact details'),
  def('members', 'write', 'Create and update member records'),
  def('members', 'delete', 'Deactivate or delete member records'),
  def('members', 'export', 'Export member data (data portability)'),
  def('staff', 'manage', 'Invite staff, assign roles, suspend and deactivate staff (owner-level; grants are limited to permissions the actor already holds)'),
  def('families', 'read', 'View family records'),
  def('families', 'write', 'Create and update families'),
  def('visitors', 'read', 'View visitor records and follow-ups'),
  def('visitors', 'write', 'Manage visitors and follow-up assignments'),

  // ── Church operations ────────────────────────────────────────────────
  def('attendance', 'read', 'View attendance records and reports'),
  def('attendance', 'write', 'Record and edit attendance'),
  def('ministries', 'read', 'View ministries and teams'),
  def('ministries', 'write', 'Manage ministries, leaders and budgets'),
  def('groups', 'read', 'View small groups'),
  def('groups', 'write', 'Manage small groups and membership'),
  def('events', 'read', 'View events and registrations'),
  def('events', 'write', 'Create and manage events'),
  def('volunteers', 'read', 'View volunteer records'),
  def('volunteers', 'write', 'Manage volunteers and shift assignments'),
  def('worship', 'read', 'View worship service plans'),
  def('worship', 'write', 'Create and manage worship service plans'),

  // ── Finance (restricted access domain) ───────────────────────────────
  def('giving', 'read', 'View donation records including donor identities'),
  def('giving', 'write', 'Record donations and manage funds'),
  def('accounting', 'read', 'View chart of accounts, journals and periods'),
  def('accounting', 'write', 'Create journal entries and manage accounts'),
  def('accounting', 'approve', 'Post journal entries and close fiscal periods'),
  def('expenses', 'read', 'View expense requests'),
  def('expenses', 'write', 'Submit expense requests'),
  def('expenses', 'approve', 'Approve or reject expense requests'),
  def('bank', 'read', 'View bank accounts and statements'),
  def('bank', 'write', 'Import bank transactions and reconcile'),

  // ── Pastoral & care (restricted access domain) ───────────────────────
  def('pastoral', 'read', 'View confidential pastoral cases and notes'),
  def('pastoral', 'write', 'Create and update pastoral cases and notes'),
  def('prayer', 'read', 'View prayer requests (respecting visibility settings)'),
  def('prayer', 'write', 'Manage prayer requests and assignments'),
  def('welfare', 'read', 'View welfare cases'),
  def('welfare', 'write', 'Manage welfare cases and assessments'),
  def('welfare', 'approve', 'Approve welfare disbursements'),

  // ── Children & safeguarding (restricted access domain) ───────────────
  def('children', 'read', 'View children, guardians and classroom records'),
  def('children', 'write', 'Manage children records, classrooms and check-in'),
  def('children', 'override', 'Release a child without a verified authorized pickup (emergency only; always audit-logged)'),
  def('safeguarding', 'read', 'View safeguarding incident records'),
  def('safeguarding', 'write', 'Record and manage safeguarding incidents'),

  // ── Digital ministry ─────────────────────────────────────────────────
  def('media', 'read', 'View sermons, series and media assets'),
  def('media', 'write', 'Publish sermons and manage media'),
  def('discipleship', 'read', 'View courses, reading plans and progress'),
  def('discipleship', 'write', 'Manage courses and reading plans'),
  def('comms', 'read', 'View announcements and campaigns'),
  def('comms', 'write', 'Publish announcements and send campaigns'),
  def('documents', 'read', 'View documents and certificates'),
  def('documents', 'write', 'Create documents and certificates'),

  // ── Insights & administration ────────────────────────────────────────
  def('reports', 'read', 'View cross-module reports and aggregated analytics'),
  def('settings', 'read', 'View church configuration'),
  def('settings', 'write', 'Manage branding, branches, services and configuration'),
  def('users', 'read', 'View staff users and roles'),
  def('users', 'write', 'Manage staff users, roles and invitations'),
  def('audit', 'read', 'View the church audit log'),
];

export const ALL_PERMISSION_KEYS = PERMISSION_DEFINITIONS.map((p) => p.key);

export function findPermission(key: string): PermissionDefinition | undefined {
  return PERMISSION_DEFINITIONS.find((p) => p.key === key);
}
