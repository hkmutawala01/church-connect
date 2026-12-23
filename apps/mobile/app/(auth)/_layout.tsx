import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../src/lib/auth';

/** Auth group: only reachable when signed out or before church selection. */
export default function AuthLayout() {
  const { status } = useAuth();
  if (status === 'ready') return <Redirect href="/(tabs)" />;
  if (status === 'loading') return null;
  return <Stack screenOptions={{ headerShown: false }} />;
}
