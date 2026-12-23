/**
 * Expo push relay — the single network boundary for device notifications.
 *
 * Separated from PushService so tests (and future FCM/APNs adapters) can
 * replace exactly this seam. Pushes carry TITLE + BODY ONLY: never
 * confidential pastoral, welfare or financial content (product spec, PART 12).
 *
 * Without EXPO_PUSH_ACCESS_TOKEN the relay is UNCONFIGURED: no network call,
 * delivery is recorded as skipped. This is the honest dev/demo default — a
 * missing credential must never look like a successful send.
 */

export const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
/** Expo's documented batch limit per request. */
export const EXPO_PUSH_BATCH = 100;

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default';
}

export interface PushRelayResult {
  /** Tickets acknowledged by the push service. */
  delivered: number;
  /** Errors that are NOT token-invalidity (rate limits, provider issues). */
  skipped: number;
  /** Tokens the provider rejects as dead (purged from device_tokens). */
  invalidTokens: string[];
  /** Which relay handled the batch. */
  relay: 'expo' | 'unconfigured';
}

export type PushRelay = (messages: ExpoPushMessage[]) => Promise<PushRelayResult>;

/** DI token for the relay implementation (see digital.module.ts). */
export const PUSH_RELAY = Symbol('PUSH_RELAY');

interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

let warnedUnconfigured = false;

/**
 * Creates the production relay. `accessToken` comes from
 * EXPO_PUSH_ACCESS_TOKEN (an Expo access token scoped to push). When absent
 * the relay short-circuits — callers still get a result object so fan-out
 * bookkeeping works identically in development and production.
 */
export function createExpoRelay(
  accessToken: string | undefined,
  fetchImpl: typeof fetch = fetch,
): PushRelay {
  return async (messages) => {
    if (!accessToken) {
      if (!warnedUnconfigured) {
        warnedUnconfigured = true;
        // One clear line per process — enough to configure it, not enough to
        // spam the logs on every campaign.
        console.warn(
          '[push] EXPO_PUSH_ACCESS_TOKEN not set — device pushes are skipped (in-app notifications still deliver).',
        );
      }
      return { delivered: 0, skipped: messages.length, invalidTokens: [], relay: 'unconfigured' };
    }

    let delivered = 0;
    let skipped = 0;
    const invalidTokens: string[] = [];

    for (let i = 0; i < messages.length; i += EXPO_PUSH_BATCH) {
      const batch = messages.slice(i, i + EXPO_PUSH_BATCH);
      try {
        const response = await fetchImpl(EXPO_PUSH_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(batch),
        });
        const payload = (await response.json()) as { data?: ExpoPushTicket[] };
        for (const [index, ticket] of (payload.data ?? []).entries()) {
          if (ticket.status === 'ok') {
            delivered += 1;
            continue;
          }
          // DeviceNotRegistered / InvalidCredentials: the token is dead —
          // purge it so it never occupies a send slot again.
          if (ticket.details?.error === 'DeviceNotRegistered' || ticket.details?.error === 'InvalidCredentials') {
            invalidTokens.push(batch[index]?.to ?? '');
          } else {
            skipped += 1;
          }
        }
      } catch {
        // Network/5xx: this batch is undelivered but the tokens are fine.
        skipped += batch.length;
      }
    }

    return { delivered, skipped, invalidTokens: invalidTokens.filter(Boolean), relay: 'expo' };
  };
}
