import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { ErrorBanner, ListRow } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

/**
 * Screen 05 — church selection: pick an affiliated church from your verified
 * memberships. The platform directory is shown for reference; joining a new
 * church requires its invitation (no unverified tenant switching).
 */
export default function SelectChurch() {
  const { api, selectChurch, signOut } = useAuth();
  const [memberships, setMemberships] = useState<{ tenant: { id: string; name: string; slug: string } }[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const session = await api.auth.me();
        setMemberships(session.memberships);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load your churches.');
      }
    })();
  }, [api]);

  async function choose(tenantId: string) {
    setBusyId(tenantId);
    setError('');
    try {
      await selectChurch(tenantId);
      // Redirect happens through the auth group layout.
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not select this church.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Choose your church</Text>
      <Text style={styles.subtitle}>
        {memberships && memberships.length === 0
          ? 'Your account is not linked to a church yet. Ask your church administrator to invite you by email.'
          : 'You can switch churches at any time from Settings.'}
      </Text>
      <ErrorBanner message={error} />
      {memberships === null ? (
        <ActivityIndicator color={palette.navy} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={memberships}
          keyExtractor={(m) => m.tenant.id}
          renderItem={({ item }) => (
            <ListRow
              title={item.tenant.name}
              subtitle={item.tenant.slug}
              right={
                busyId === item.tenant.id ? <ActivityIndicator color={palette.gold} /> : null
              }
              onPress={() => choose(item.tenant.id)}
            />
          )}
        />
      )}
      <Text style={styles.signout} onPress={() => void signOut()}>
        Sign out
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: palette.bg, padding: spacing.xl, gap: spacing.md },
  title: { ...typography.title },
  subtitle: { ...typography.small },
  signout: { ...typography.small, color: palette.danger, textAlign: 'center', paddingVertical: spacing.lg },
});
