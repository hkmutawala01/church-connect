/**
 * Permissions that require active MFA in production (audit round 4, N10;
 * corrected in the re-audit, N5): accounts whose roles grant any of these
 * must complete MFA before their tenant-scoped API calls are served. Login,
 * /me and the MFA enrollment routes keep working, so privileged users can
 * enroll without being locked out.
 *
 * N5 (re-audit): the old list named 'care:write', which does not exist —
 * senior pastors, assistant pastors and children's workers held pastoral,
 * welfare and children's permissions that were NOT in the set, so they
 * worked without MFA. Every key below is verified against the catalog by a
 * regression test, and the list covers the sensitive READS as well: seeing
 * pastoral notes, welfare cases, safeguarding incidents or giving records
 * is at least as sensitive as writing them.
 */
export const MFA_SENSITIVE_PERMISSIONS: ReadonlySet<string> = new Set([
  // Confidential pastoral & people domains.
  'pastoral:read',
  'pastoral:write',
  'prayer:read',
  'prayer:write',
  'welfare:read',
  'welfare:write',
  'welfare:approve',
  'children:read',
  'children:write',
  'children:override',
  'safeguarding:read',
  'safeguarding:write',
  // Financial integrity.
  'giving:read',
  'giving:write',
  'accounting:read',
  'accounting:write',
  'accounting:approve',
  'expenses:read',
  'expenses:write',
  'expenses:approve',
  // Administrative power.
  'members:write',
  'settings:write',
  'staff:manage',
  'audit:read',
]);
