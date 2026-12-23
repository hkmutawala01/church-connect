/**
 * Ingress guard for Safaricom callback routes (defense-in-depth layer for
 * audit C1 — the PRIMARY protection is independent verification of every
 * success claim through Daraja's transaction-status query; see
 * mpesa.service.ts).
 *
 * When MPESA_CALLBACK_ALLOWED_IPS is configured (comma-separated exact IPs
 * or IPv4 CIDR ranges, e.g. "196.201.214.200,196.201.214.0/24"), callback
 * requests from any other source are rejected with 403. Unconfigured = the
 * guard is bypassed (development / simulated mode), which the operations
 * runbook calls out as a production checklist item.
 */

export function loadCallbackIpAllowlist(): string[] | null {
  const raw = process.env.MPESA_CALLBACK_ALLOWED_IPS;
  if (!raw?.trim()) return null;
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function ipv4ToLong(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

/** Does `ip` fall inside `entry` (exact IP or IPv4 CIDR)? */
function ipMatchesEntry(ip: string, entry: string): boolean {
  if (ip === entry) return true; // exact IPv4 or IPv6

  const [base, prefixRaw] = entry.split('/');
  const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;

  const ipLong = ipv4ToLong(ip);
  const baseLong = ipv4ToLong(base);
  if (ipLong === null || baseLong === null) return false;

  if (prefix === 0) return true;
  const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipLong & mask) === (baseLong & mask);
}

/** True when the client IP is covered by the allowlist (IPv6 never matches CIDR entries). */
export function ipAllowedBy(ip: string, allowlist: string[]): boolean {
  if (ip === 'unknown') return false; // unresolvable client → deny
  // Express may report IPv6-mapped IPv4 (::ffff:41.90.0.1) — test both forms.
  const candidates = ip.startsWith('::ffff:') && ip.includes('.') ? [ip, ip.slice(7)] : [ip];
  return candidates.some((candidate) => allowlist.some((entry) => ipMatchesEntry(candidate, entry)));
}
