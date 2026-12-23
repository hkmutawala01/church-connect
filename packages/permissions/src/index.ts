import { ALL_PERMISSION_KEYS, PERMISSION_DEFINITIONS } from './catalog';
import { ROLE_TEMPLATES, TENANT_ROLE_TEMPLATES } from './roles';

export * from './catalog';
export * from './roles';

/** Runtime check used by guards and tests. */
export function isValidPermission(key: string): boolean {
  return ALL_PERMISSION_KEYS.includes(key);
}

/** True when every required permission is present in the granted set. */
export function hasAllPermissions(granted: Iterable<string>, required: string[]): boolean {
  const set = new Set(granted);
  return required.every((p) => set.has(p));
}

/** True when at least one required permission is present (OR semantics). */
export function hasAnyPermission(granted: Iterable<string>, required: string[]): boolean {
  const set = new Set(granted);
  return required.some((p) => set.has(p));
}

/** Union of permissions for a set of role template keys (used by seeds). */
export function permissionsForTemplates(roleKeys: string[]): string[] {
  const out = new Set<string>();
  for (const key of roleKeys) {
    const template = ROLE_TEMPLATES.find((r) => r.key === key);
    if (template) template.permissions.forEach((p) => out.add(p));
  }
  return [...out];
}

/** Permissions grouped by resource — used by settings UIs. */
export function permissionsByResource(): Record<string, { key: string; description: string }[]> {
  const grouped: Record<string, { key: string; description: string }[]> = {};
  for (const p of PERMISSION_DEFINITIONS) {
    grouped[p.resource] = grouped[p.resource] ?? [];
    grouped[p.resource].push({ key: p.key, description: p.description });
  }
  return grouped;
}

export { TENANT_ROLE_TEMPLATES };
