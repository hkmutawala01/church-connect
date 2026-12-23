import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/lib/auth';
import { ErrorBanner, Field, PrimaryButton } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

/** Screens 03 — email login. */
export default function Login() {
  const { signIn, selectChurch } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const outcome = await signIn(email.trim().toLowerCase(), password);
      // signIn auto-selects a single membership; the router redirects from
      // the auth group layout. Multiple memberships → church selection.
      if (outcome === 'needsChurch') {
        router.replace('/(auth)/select-church');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={styles.title}>Welcome back</Text>
      <Text style={styles.subtitle}>Sign in with your email.</Text>
      <View style={{ gap: spacing.md, width: '100%' }}>
        <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry />
        <ErrorBanner message={error} />
        <PrimaryButton title="Sign in" onPress={submit} busy={busy} disabled={!email || !password} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: palette.bg,
    padding: spacing.xl,
    justifyContent: 'center',
    gap: spacing.lg,
  },
  title: { ...typography.title },
  subtitle: { ...typography.small },
});
