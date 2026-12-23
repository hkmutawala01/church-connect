import { Link, Redirect } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { GhostButton, PrimaryButton } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

/** Screen 02 — Welcome: sign in, create account, or explore as guest. */
export default function Welcome() {
  const { status, session } = useAuth();
  if (status === 'ready') return <Redirect href="/(tabs)" />;

  const needsChurch = status === 'needsChurch';

  return (
    <View style={styles.hero}>
      <View style={styles.mark}>
        <Text style={styles.markText}>CC</Text>
      </View>
      <Text style={styles.brand}>Church Connect</Text>
      <Text style={styles.tagline}>{needsChurch ? 'Almost there — choose your church.' : 'Grow in faith. Stay connected with your church family.'}</Text>

      <View style={{ width: '100%', gap: spacing.md, marginTop: spacing.xxl }}>
        <Link href="/(auth)/login" asChild>
          <PrimaryButton title={needsChurch ? 'Continue' : 'Sign in'} onPress={() => {}} />
        </Link>
        {!needsChurch ? (
          <Link href="/(auth)/register" asChild>
            <GhostButton title="Create an account" onPress={() => {}} />
          </Link>
        ) : null}
      </View>
      {session ? null : (
        <Text style={styles.footnote}>Your church must invite you or appear in the directory to join.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    flex: 1,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  mark: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: { color: palette.navy, fontSize: 34, fontWeight: '800' },
  brand: { ...typography.title, color: palette.white, marginTop: spacing.lg },
  tagline: { ...typography.body, color: 'rgba(255,255,255,0.75)', marginTop: spacing.sm, textAlign: 'center' },
  footnote: { ...typography.small, color: 'rgba(255,255,255,0.5)', marginTop: spacing.lg, textAlign: 'center' },
});
