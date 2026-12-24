import { ALL_PERMISSION_KEYS } from './catalog';

/**
 * Default role templates.
 *
 * Roles are DATA, not code: on tenant onboarding each template is copied into
 * that tenant's `roles` table, after which the church can customize
 * permissions or add custom roles. The platform administrator role is
 * platform-scoped and deliberately holds NO tenant-data permissions.
 */

export type RoleScope = 'platform' | 'tenant';

export interface RoleTemplate {
  key: string;
  name: string;
  description: string;
  scope: RoleScope;
  permissions: string[];
}

const read = (...resources: string[]) => resources.map((r) => `${r}:read`);
const write = (...resources: string[]) => resources.map((r) => `${r}:write`);

/** Every tenant-scope permission (for the church owner role). */
const ALL_TENANT_PERMISSIONS = ALL_PERMISSION_KEYS.filter((k) => !k.startsWith('platform:'));

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    key: 'platform_administrator',
    name: 'Platform Administrator',
    description: 'Operates the SaaS platform: tenants, plans, subscriptions and support. Has no access to church-confidential data.',
    scope: 'platform',
    permissions: ALL_PERMISSION_KEYS.filter((k) => k.startsWith('platform:')),
  },
  {
    key: 'church_owner',
    name: 'Church Owner',
    description: 'Full control of the church environment, including administration and configuration.',
    scope: 'tenant',
    permissions: ALL_TENANT_PERMISSIONS,
  },
  {
    key: 'senior_pastor',
    name: 'Senior Pastor',
    description: 'Leadership oversight: congregation, pastoral care, prayer and aggregated reporting. Individual giving records and safeguarding incidents require separate grants.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'families', 'visitors', 'attendance', 'ministries', 'groups', 'events', 'volunteers', 'worship', 'media', 'discipleship', 'comms', 'documents', 'reports', 'settings', 'users', 'audit'),
      ...write('pastoral', 'prayer', 'welfare', 'media', 'comms'),
      ...read('pastoral', 'prayer', 'welfare'),
      'welfare:approve',
      'discipleship:write',
      'children:override',
    ],
  },
  {
    key: 'assistant_pastor',
    name: 'Assistant Pastor',
    description: 'Supports the senior pastor with member care and services.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'families', 'visitors', 'attendance', 'ministries', 'groups', 'events', 'worship', 'media', 'discipleship', 'comms'),
      ...write('pastoral', 'prayer'),
      ...read('pastoral', 'prayer'),
    ],
  },
  {
    key: 'branch_pastor',
    name: 'Branch Pastor',
    description: 'Shepherds one branch: members, attendance and pastoral care.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'families', 'visitors', 'attendance', 'ministries', 'groups', 'events', 'worship', 'media', 'discipleship'),
      ...write('members', 'attendance', 'pastoral', 'prayer'),
      ...read('pastoral', 'prayer'),
    ],
  },
  {
    key: 'church_administrator',
    name: 'Church Administrator',
    description: 'Day-to-day administration: people, events, communication and configuration. No confidential pastoral or safeguarding access.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'families', 'visitors', 'attendance', 'ministries', 'groups', 'events', 'volunteers', 'worship', 'giving', 'accounting', 'children', 'media', 'discipleship', 'comms', 'documents', 'reports', 'settings', 'users', 'audit'),
      ...write('members', 'families', 'visitors', 'attendance', 'ministries', 'groups', 'events', 'volunteers', 'worship', 'children', 'media', 'comms', 'documents', 'settings', 'users'),
      'members:export',
      'children:override',
      'staff:read',
      'staff:manage',
    ],
  },
  {
    key: 'secretary',
    name: 'Secretary',
    description: 'Records and correspondence.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'families', 'visitors', 'attendance', 'ministries', 'groups', 'events', 'documents', 'reports'),
      ...write('members', 'families', 'visitors', 'attendance', 'events', 'comms', 'documents'),
      'comms:read',
    ],
  },
  {
    key: 'treasurer',
    name: 'Treasurer',
    description: 'Full financial stewardship: giving, ledger, expenses and reconciliation.',
    scope: 'tenant',
    permissions: [
      ...read('giving', 'accounting', 'expenses', 'bank', 'reports', 'members', 'audit'),
      ...write('giving', 'accounting', 'expenses', 'bank'),
      'accounting:approve',
      'expenses:approve',
    ],
  },
  {
    key: 'finance_officer',
    name: 'Finance Officer',
    description: 'Records transactions and prepares reports; approvals held by the treasurer.',
    scope: 'tenant',
    permissions: [
      ...read('giving', 'accounting', 'expenses', 'bank', 'reports', 'members'),
      ...write('giving', 'accounting', 'expenses', 'bank'),
    ],
  },
  {
    key: 'ministry_leader',
    name: 'Ministry Leader',
    description: 'Leads a ministry department.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'attendance', 'ministries', 'groups', 'events', 'volunteers', 'documents', 'comms'),
      ...write('ministries', 'attendance', 'events', 'volunteers', 'comms'),
    ],
  },
  {
    key: 'fellowship_leader',
    name: 'Fellowship Leader',
    description: 'Leads a small group or fellowship.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'attendance', 'groups', 'events', 'comms'),
      ...write('groups', 'attendance', 'comms'),
    ],
  },
  {
    key: 'worship_leader',
    name: 'Worship Leader',
    description: 'Plans worship services and media.',
    scope: 'tenant',
    permissions: [
      ...read('members', 'attendance', 'events', 'worship', 'media'),
      ...write('worship', 'events', 'media'),
    ],
  },
  {
    key: 'usher',
    name: 'Usher',
    description: 'Check-in and service support.',
    scope: 'tenant',
    permissions: [
      ...read('attendance', 'events', 'members'),
      'attendance:write',
    ],
  },
  {
    key: 'children_ministry_worker',
    name: 'Children Ministry Worker',
    description: 'Serves in children ministry: registry, classrooms and secure check-in. Safeguarding incidents are visible only with the separate safeguarding grant.',
    scope: 'tenant',
    permissions: [
      ...read('children', 'members', 'attendance', 'events'),
      ...write('children', 'attendance'),
    ],
  },
  {
    key: 'volunteer',
    name: 'Volunteer',
    description: 'Serves in events and ministries.',
    scope: 'tenant',
    permissions: [...read('events', 'attendance', 'media', 'discipleship')],
  },
  {
    key: 'member',
    name: 'Member',
    description: 'Church member using the member app. Self-service (own giving history, own family, own prayer requests) is identity-based and needs no staff permissions.',
    scope: 'tenant',
    permissions: [...read('events', 'media', 'discipleship')],
  },
  {
    key: 'visitor',
    name: 'Visitor',
    description: 'Guest exploring the church app.',
    scope: 'tenant',
    permissions: [...read('events', 'media')],
  },
];

export function getRoleTemplate(key: string): RoleTemplate | undefined {
  return ROLE_TEMPLATES.find((r) => r.key === key);
}

export const TENANT_ROLE_TEMPLATES = ROLE_TEMPLATES.filter((r) => r.scope === 'tenant');
export const PLATFORM_ROLE_TEMPLATES = ROLE_TEMPLATES.filter((r) => r.scope === 'platform');
