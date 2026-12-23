import { describe, it, expect } from 'vitest';
import {
  ALL_PERMISSION_KEYS,
  ROLE_TEMPLATES,
  TENANT_ROLE_TEMPLATES,
  isValidPermission,
  hasAllPermissions,
  permissionsForTemplates,
} from '../src';

describe('permission catalog', () => {
  it('has no duplicate permission keys', () => {
    expect(new Set(ALL_PERMISSION_KEYS).size).toBe(ALL_PERMISSION_KEYS.length);
  });

  it('formats every key as resource:action (platform namespace allowed)', () => {
    for (const key of ALL_PERMISSION_KEYS) {
      // Tenant permissions: resource:action. Platform permissions use the
      // reserved `platform:` namespace: platform:resource:action.
      expect(key).toMatch(/^[a-z_]+(:[a-z_]+)+$/);
    }
  });
});

describe('role templates', () => {
  it('contains the 17 default roles', () => {
    expect(ROLE_TEMPLATES).toHaveLength(17);
  });

  it('grants the platform administrator zero tenant-data permissions', () => {
    const admin = ROLE_TEMPLATES.find((r) => r.key === 'platform_administrator')!;
    expect(admin.permissions.every((p) => p.startsWith('platform:'))).toBe(true);
  });

  it('never auto-grants restricted permissions outside their access domain', () => {
    const churchAdmin = ROLE_TEMPLATES.find((r) => r.key === 'church_administrator')!;
    expect(churchAdmin.permissions).not.toContain('pastoral:read');
    expect(churchAdmin.permissions).not.toContain('safeguarding:read');
    const seniorPastor = ROLE_TEMPLATES.find((r) => r.key === 'senior_pastor')!;
    expect(seniorPastor.permissions).not.toContain('giving:read');
    expect(seniorPastor.permissions).not.toContain('safeguarding:read');
    expect(seniorPastor.permissions).not.toContain('accounting:approve');
  });

  it('references only valid permission keys', () => {
    for (const role of ROLE_TEMPLATES) {
      for (const p of role.permissions) {
        expect(isValidPermission(p), `${role.key} -> ${p}`).toBe(true);
      }
    }
  });

  it('keeps every role within its declared scope', () => {
    for (const role of TENANT_ROLE_TEMPLATES) {
      expect(role.permissions.some((p) => p.startsWith('platform:')), role.key).toBe(false);
    }
  });

  it('unions permissions across templates', () => {
    const merged = permissionsForTemplates(['usher', 'secretary']);
    expect(hasAllPermissions(merged, ['attendance:write', 'members:write'])).toBe(true);
  });
});
