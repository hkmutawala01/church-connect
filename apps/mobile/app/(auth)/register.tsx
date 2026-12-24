import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/lib/auth';
import { ErrorBanner, Field, PrimaryButton } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

/** Screen 04 — member registration. */
export default function Register() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const outcome = await register({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim() || undefined,
        password: form.password,
      });
      if (outcome === 'verifyEmail') {
        // Audit round 4, N13: no tokens until the email link is used.
        setError('Check your email and use the verification link, then sign in.');
        return;
      }
      router.replace('/(auth)/select-church');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  const valid =
    form.firstName.trim().length > 0 && form.lastName.trim().length > 0 && form.email.includes('@') && form.password.length >= 8;

  return (
    <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={styles.title}>Create your account</Text>
      <View style={{ gap: spacing.md, width: '100%' }}>
        <Field label="First name" value={form.firstName} onChangeText={(v) => setForm((p) => ({ ...p, firstName: v }))} autoCapitalize="words" />
        <Field label="Last name" value={form.lastName} onChangeText={(v) => setForm((p) => ({ ...p, lastName: v }))} autoCapitalize="words" />
        <Field label="Email" value={form.email} onChangeText={(v) => setForm((p) => ({ ...p, email: v }))} keyboardType="email-address" />
        <Field label="Phone (optional)" value={form.phone} onChangeText={(v) => setForm((p) => ({ ...p, phone: v }))} keyboardType="phone-pad" />
        <Field label="Password (min 8 characters)" value={form.password} onChangeText={(v) => setForm((p) => ({ ...p, password: v }))} secureTextEntry />
        <ErrorBanner message={error} />
        <PrimaryButton title="Create account" onPress={submit} busy={busy} disabled={!valid} />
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
});
