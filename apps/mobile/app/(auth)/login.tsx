import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/lib/auth';
import { ErrorBanner, Field, PrimaryButton } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

/** Screens 03 — email login, with a second-factor step for MFA accounts. */
export default function Login() {
  const { signIn, completeMfa } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Set when the password is accepted but TOTP is enabled on the account. */
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const outcome = await signIn(email.trim().toLowerCase(), password);
      // signIn auto-selects a single membership; the router redirects from
      // the auth group layout. Multiple memberships → church selection.
      if (typeof outcome === 'string' && outcome === 'needsChurch') {
        router.replace('/(auth)/select-church');
      } else if (typeof outcome === 'object') {
        setMfaToken(outcome.mfaToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function submitCode() {
    if (!mfaToken) return;
    setBusy(true);
    setError('');
    try {
      const outcome = await completeMfa(mfaToken, code.trim());
      if (outcome === 'needsChurch') {
        router.replace('/(auth)/select-church');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not match.');
    } finally {
      setBusy(false);
    }
  }

  if (mfaToken) {
    return (
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Text style={styles.title}>Two-factor verification</Text>
        <Text style={styles.subtitle}>
          Enter the 6-digit code from your authenticator app, or a backup code.
        </Text>
        <View style={{ gap: spacing.md, width: '100%' }}>
          <Field
            label="Verification code"
            value={code}
            onChangeText={(text) => setCode(text.toUpperCase())}
            placeholder="123456 or ABCD-2345"
            autoCapitalize="characters"
          />
          <ErrorBanner message={error} />
          <PrimaryButton title="Verify and sign in" onPress={submitCode} busy={busy} disabled={code.length < 6} />
          <PrimaryButton
            title="Use a different account"
            onPress={() => {
              setMfaToken(null);
              setCode('');
              setError('');
            }}
          />
        </View>
      </KeyboardAvoidingView>
    );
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
