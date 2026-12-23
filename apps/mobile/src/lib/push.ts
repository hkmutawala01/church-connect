/**
 * Device push notifications (R2c) — Expo push tokens.
 *
 * On a successful sign-in the app asks the user for notification permission,
 * obtains the Expo push token and registers it with the member's account
 * (idempotent per token). Campaigns and automation digests then reach the
 * lock screen with title + body only — never confidential content.
 *
 * Tapping a notification opens the in-app notifications screen, where the
 * member sees the full (still non-confidential) message.
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { ApiClient } from '@church-connect/api-client';

/** One registration per process: avoids re-asking permission on every navigation. */
let registeredToken: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowAlarm: false,
  }),
});

/**
 * Registers the device for push. Safe to call repeatedly and in any
 * environment: refuses silently on web, when permission is denied, or when
 * no EAS project is configured (Expo push tokens need `extra.eas.projectId`
 * at build time — see apps/mobile/README.md).
 */
export async function registerForPush(api: ApiClient): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const settings = await Notifications.getPermissionsAsync();
    let granted = settings.granted;
    if (!granted && settings.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return null;

    const token = await Notifications.getExpoPushTokenAsync();
    if (!token.data || token.data === registeredToken) return registeredToken;
    registeredToken = token.data;

    await api.me.registerDevice({
      token: token.data,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: Constants.expoConfig?.version,
    });
    return token.data;
  } catch {
    // Emulators without push, missing EAS projectId, offline — the app works
    // fine without push; in-app notifications still deliver on refresh.
    return null;
  }
}

/** Clears the in-process registration state on sign-out. */
export function resetPushRegistration(): void {
  registeredToken = null;
}

/**
 * Tapping a notification deep-links to the notifications screen. Returns the
 * unsubscribe function — mounted once by the root layout.
 */
export function listenForNotificationTaps(
  onOpen: () => void,
): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener(() => {
    onOpen();
  });
  return () => subscription.remove();
}
