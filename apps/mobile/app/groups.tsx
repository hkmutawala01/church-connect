import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Screen, SectionTitle } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface CommunityData {
  groups: { id: string; name: string; meetingDay: number | null; meetingTime: string | null; location: string | null }[];
  ministries: { id: string; name: string; role: string; status: string }[];
}

/** Screens 19–21 — my groups and ministries. */
export default function Groups() {
  const { api } = useAuth();
  const [data, setData] = useState<CommunityData | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.me.community();
      setData(result);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your community.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SectionTitle>My small groups</SectionTitle>
      {!data || data.groups.length === 0 ? (
        <EmptyState text="You are not in a small group yet — ask a leader to add you." />
      ) : (
        <AppCard>
          {data.groups.map((group) => (
            <View key={group.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{group.name}</Text>
                <Text style={typography.small}>
                  {group.meetingDay != null ? `${DAYS[group.meetingDay] ?? ''} ${group.meetingTime ?? ''}` : 'Meeting time TBC'}
                  {group.location ? ` · ${group.location}` : ''}
                </Text>
              </View>
            </View>
          ))}
        </AppCard>
      )}

      <SectionTitle>My ministries</SectionTitle>
      {!data || data.ministries.length === 0 ? (
        <EmptyState text="You have not joined a ministry yet." />
      ) : (
        <AppCard>
          {data.ministries.map((ministry) => (
            <View key={ministry.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{ministry.name}</Text>
                <Text style={typography.small}>Role: {ministry.role}</Text>
              </View>
              <Badge text={ministry.status} tone={ministry.status === 'active' ? 'success' : 'neutral'} />
            </View>
          ))}
        </AppCard>
      )}
    </Screen>
  );
}

const styles = {
  row: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: spacing.md, paddingVertical: spacing.md },
  rowTitle: { fontWeight: '700' as const, fontSize: 15, color: palette.text },
};
