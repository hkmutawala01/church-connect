/**
 * Re-audit N5: the MFA-required permission list must name REAL permission
 * keys (the old list contained 'care:write', which does not exist) and must
 * cover the sensitive READS — seeing pastoral notes, welfare cases,
 * safeguarding incidents or giving records is at least as sensitive as
 * writing them. Every tenant role template with confidential-domain access
 * must therefore be gated.
 */
import { describe, expect, it } from 'vitest';
import { PERMISSION_DEFINITIONS, TENANT_ROLE_TEMPLATES } from '@church-connect/permissions';
import { MFA_SENSITIVE_PERMISSIONS } from '../src/common/mfa-sensitive';

const catalog = new Set(PERMISSION_DEFINITIONS.map((p) => p.key));

const CONFIDENTIAL_DOMAINS = [
  'pastoral:',
  'prayer:',
  'welfare:',
  'children:',
  'safeguarding:',
  'giving:',
  'accounting:',
  'expenses:',
];

describe('N5: MFA-required permissions', () => {
  it('names only permissions that actually exist in the catalog', () => {
    const phantoms = [...MFA_SENSITIVE_PERMISSIONS].filter((key) => !catalog.has(key));
    expect(phantoms).toEqual([]); // the old 'care:write' bug, structurally
  });

  it('includes the sensitive READS, not just writes', () => {
    for (const key of ['pastoral:read', 'welfare:read', 'children:read', 'safeguarding:read', 'giving:read', 'accounting:read']) {
      expect(MFA_SENSITIVE_PERMISSIONS.has(key)).toBe(true);
    }
  });

  it('gates EVERY tenant role that touches a confidential domain', () => {
    const ungated: string[] = [];
    for (const template of TENANT_ROLE_TEMPLATES) {
      const confidential = template.permissions.some((p) => CONFIDENTIAL_DOMAINS.some((d) => p.startsWith(d)));
      if (!confidential) continue;
      const gated = template.permissions.some((p) => MFA_SENSITIVE_PERMISSIONS.has(p));
      if (!gated) ungated.push(template.key);
    }
    // senior_pastor, assistant_pastor, branch_pastor, treasurer, children
    // worker … — none of them may reach confidential data without MFA.
    expect(ungated).toEqual([]);
  });

  it('does NOT gate an ordinary member role', () => {
    const member = TENANT_ROLE_TEMPLATES.find((t) => t.key === 'member');
    expect(member).toBeTruthy();
    expect(member!.permissions.some((p) => MFA_SENSITIVE_PERMISSIONS.has(p))).toBe(false);
  });
});
