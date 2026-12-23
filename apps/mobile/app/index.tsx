import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { palette, spacing, typography } from '../src/lib/theme';

/** Splash gate: brand mark while the session restores, then route. */
export default function Index() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.splash}>
        <View style={styles.mark}>
          <Text style={styles.markText}>CC</Text>
        </View>
        <Text style={styles.title}>Church Connect</Text>
        <ActivityIndicator color={palette.gold} style={{ marginTop: spacing.xl }} />
      </View>
    );
  }
  if (status === 'ready') return <Redirect href="/(tabs)" />;
  return <Redirect href="/(auth)/welcome" />;
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: palette.navy, alignItems: 'center', justifyContent: 'center' },
  mark: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: { color: palette.navy, fontSize: 32, fontWeight: '800' },
  title: { ...typography.title, color: palette.white, marginTop: spacing.lg },
});
