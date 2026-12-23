import { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { AuthProvider } from '../src/lib/auth';
import { listenForNotificationTaps } from '../src/lib/push';
import { palette } from '../src/lib/theme';

/** Tapping a push notification deep-links to the notifications screen. */
function PushTapListener() {
  const router = useRouter();
  useEffect(() => {
    // The push payload carries title/body only; the full (still
    // non-confidential) message list lives on the notifications screen.
    return listenForNotificationTaps(() => router.push('/notifications'));
  }, [router]);
  return null;
}

/**
 * Root layout. app/index.tsx is the splash gate: it restores the session and
 * redirects to (auth)/welcome or (tabs). Each group layout additionally
 * guards its own routes.
 */
export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <AuthProvider>
      <PushTapListener />
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: palette.navy },
          headerTintColor: palette.white,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: palette.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sermons" options={{ title: 'Sermons' }} />
        <Stack.Screen name="sermon-player" options={{ title: 'Now playing' }} />
        <Stack.Screen name="prayer" options={{ title: 'Prayer' }} />
        <Stack.Screen name="groups" options={{ title: 'My community' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="profile" options={{ title: 'My profile' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      </Stack>
    </AuthProvider>
  );
}
