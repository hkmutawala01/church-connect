/**
 * Bound concurrent scrypt/Argon2 work across every API call site. Password
 * hashing is memory intensive, so all routes share the same process-wide
 * slots instead of only the login service being gated.
 */
const HASH_CONCURRENCY = 2;
let hashSlotsInUse = 0;
const hashWaiters: Array<() => void> = [];

export async function withPasswordHashSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (hashSlotsInUse >= HASH_CONCURRENCY) {
    await new Promise<void>((resolve) => hashWaiters.push(resolve));
  }
  hashSlotsInUse += 1;
  try {
    return await fn();
  } finally {
    hashSlotsInUse -= 1;
    hashWaiters.shift()?.();
  }
}
