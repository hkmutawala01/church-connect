import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { AppCard, ListRow, Screen } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

/** Screen hub — sermons, community, prayer, notifications, profile, settings. */
export default function More() {
  const { session, signOut } = useAuth();
  const router = useRouter();

  return (
    <Screen>
      <AppCard>
        <Text style={styles.name}>{session?.userName ?? 'Member'}</Text>
        <Text style={typography.small}>{session?.email}</Text>
        <Text style={typography.small}>
          {session?.tenantName ?? 'No church selected'} · {session?.tenantSlug ?? ''}
        </Text>
      </AppCard>

      <AppCard>
        <ListRow title="Sermons" subtitle="Listen to published messages" onPress={() => router.push('/sermons')} />
        <ListRow title="My community" subtitle="Your small groups and ministries" onPress={() => router.push('/groups')} />
        <ListRow title="Prayer" subtitle="Submit and follow prayer requests" onPress={() => router.push('/prayer')} />
        <ListRow title="Notifications" subtitle="Announcements and alerts" onPress={() => router.push('/notifications')} />
        <ListRow title="My profile" subtitle="Membership details" onPress={() => router.push('/profile')} />
        <ListRow title="Settings" subtitle="Privacy, data and account" onPress={() => router.push('/settings')} />
      </AppCard>

      <AppCard>
        <ListRow title="Sign out" onPress={() => void signOut()} />
      </AppCard>

      <Text style={styles.footnote}>Church Connect — open-source church platform</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 20, fontWeight: '800', color: palette.text },
  footnote: { ...typography.small, textAlign: 'center', color: palette.grey, paddingVertical: spacing.lg },
});
