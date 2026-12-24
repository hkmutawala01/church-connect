/**
 * Permissions that require active MFA in production (audit round 4, N10):
 * accounts whose roles grant any of these must complete MFA before their
 * tenant-scoped API calls are served. Login, /me and the MFA enrollment
 * routes keep working, so privileged users can enroll without being locked
 * out.
 */
export const MFA_SENSITIVE_PERMISSIONS: ReadonlySet<string> = new Set([
  'giving:write',
  'care:write',
  'members:write',
  'settings:write',
  'safeguarding:write',
  'staff:manage',
]);
