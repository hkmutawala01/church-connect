/**
 * Fixed-precision money helpers.
 *
 * The platform NEVER does arithmetic on floating-point money. Amounts are
 * stored as PostgreSQL `numeric(14,2)` (exchanged as strings) and computed
 * as integer minor units (cents) using these helpers.
 */

/** Maximum representable amount: 99,999,999,999.99 — enforced by numeric(14,2). */
export const MAX_AMOUNT_MINOR = 9_999_999_999_9999;

/**
 * Parse a decimal amount string ("1234.50", "1,234.50", "1234") into integer
 * minor units (123450). Throws on more than two decimal places or invalid
 * input — financial input is strict by design.
 */
export function toMinorUnits(input: string | number): number {
  const raw = typeof input === 'number' ? input.toFixed(2) : input.trim().replace(/,/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw new Error(`Invalid monetary amount: "${input}"`);
  const whole = match[1];
  const frac = (match[2] ?? '').padEnd(2, '0');
  const minor = Number(`${whole}${frac}`);
  if (!Number.isSafeInteger(minor)) throw new Error(`Amount out of range: "${input}"`);
  if (minor > MAX_AMOUNT_MINOR) throw new Error(`Amount out of range: "${input}"`);
  return minor;
}

/** Integer minor units → canonical decimal string ("1234.50"). */
export function fromMinorUnits(minor: number): string {
  if (!Number.isSafeInteger(minor)) throw new Error(`Invalid minor units: ${minor}`);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Add a list of minor-unit amounts. */
export function sumMinor(amounts: number[]): number {
  return amounts.reduce((a, b) => a + b, 0);
}

/** Format minor units for display, e.g. "KES 1,234.50". */
export function formatMoney(minor: number, currency = 'KES', locale = 'en-KE'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(minor / 100);
}
