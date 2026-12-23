import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Screen } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

interface EventItem {
  id: string;
  title: string;
  startsAt: string;
  location: string | null;
  category: string;
}

/** Screen 16 — Events: what's coming up at your church. */
export default function Events() {
  const { api } = useAuth();
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const summary = await api.me.summary();
      setEvents(summary.events);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load events.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen>
      <ErrorBanner message={error} />
      {events === null ? null : events.length === 0 ? (
        <EmptyState text="No upcoming events — check back soon." />
      ) : (
        <AppCard>
          {events.map((event) => {
            const d = new Date(event.startsAt);
            return (
              <View key={event.id} style={styles.event}>
                <View style={styles.dateBox}>
                  <Text style={styles.dateDay}>{String(d.getDate()).padStart(2, '0')}</Text>
                  <Text style={styles.dateMonth}>{d.toLocaleDateString(undefined, { month: 'short' }).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.eventTitle}>{event.title}</Text>
                  <Text style={typography.small}>
                    {d.toLocaleDateString(undefined, { weekday: 'long' })} · {d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                    {event.location ? ` · ${event.location}` : ''}
                  </Text>
                </View>
                <Badge text={event.category} tone="accent" />
              </View>
            );
          })}
        </AppCard>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  event: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  dateBox: { alignItems: 'center', backgroundColor: palette.navy, borderRadius: 10, paddingHorizontal: spacing.md, paddingVertical: 6 },
  dateDay: { color: palette.white, fontSize: 20, fontWeight: '800' },
  dateMonth: { color: palette.gold, fontSize: 10, fontWeight: '700' },
  eventTitle: { fontWeight: '700', fontSize: 15, color: palette.text },
});
