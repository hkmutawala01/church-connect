import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/lib/auth';
import { cacheGet, cachePut, scopedKey } from '../../src/lib/offline';
import { AppCard, Badge, EmptyState, ErrorBanner, ListRow, Screen, SectionTitle } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

interface Summary {
  announcements: { id: string; title: string; body: string; publishedAt: string | null }[];
  events: { id: string; title: string; startsAt: string; location: string | null; category: string }[];
  nextService: { name: string; when: string } | null;
  unreadNotifications: number;
}

/** Screen 06 — personalized church dashboard. */
export default function Home() {
  const { api, session } = useAuth();
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const cacheKey = scopedKey(session, 'home.summary');
    try {
      const data = await api.me.summary();
      setSummary(data);
      setOffline(false);
      await cachePut(cacheKey, data);
    } catch {
      const cached = await cacheGet<Summary>(cacheKey);
      if (cached) {
        setSummary(cached);
        setOffline(true);
      } else {
        setError('Could not load your church home.');
      }
    }
  }, [api, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const accent = session?.accentColor ?? palette.gold;

  const tiles: { label: string; route: string }[] = [
    { label: 'Bible', route: '/(tabs)/bible' },
    { label: 'Sermons', route: '/sermons' },
    { label: 'Events', route: '/(tabs)/events' },
    { label: 'Giving', route: '/(tabs)/give' },
    { label: 'Groups', route: '/groups' },
    { label: 'Prayer', route: '/prayer' },
  ];

  return (
    <Screen>
      <View style={styles.hero}>
        <View>
          <Text style={styles.heroHello}>Welcome back,</Text>
          <Text style={styles.heroName}>{session?.userName ?? 'Friend'}</Text>
          <Text style={styles.heroTagline}>Grow in Faith. Together in Christ.</Text>
        </View>
        <Pressable onPress={() => router.push('/notifications')}>
          <View style={styles.bell}>
            <Text style={{ color: palette.white, fontWeight: '800' }}>
              {(summary?.unreadNotifications ?? 0) > 0 ? String(summary?.unreadNotifications) : '•'}
            </Text>
          </View>
        </Pressable>
      </View>

      {offline ? <Badge text="Showing offline copy" tone="warning" /> : null}
      <ErrorBanner message={error} />

      {summary?.nextService ? (
        <AppCard>
          <View style={styles.nextService}>
            <View style={styles.nextServiceIcon}>
              <Text style={{ fontSize: 20 }}>🗓</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.nextServiceLabel}>Next Service</Text>
              <Text style={styles.nextServiceTitle}>{summary.nextService.name}</Text>
              <Text style={typography.small}>{formatServiceWhen(summary.nextService.when)}</Text>
            </View>
            <Pressable onPress={() => router.push('/(tabs)/events')}>
              <Text style={styles.nextServiceLink}>Details →</Text>
            </Pressable>
          </View>
        </AppCard>
      ) : null}

      <View style={styles.quickGrid}>
        {tiles.map((tile) => (
          <QuickTile key={tile.label} label={tile.label} accent={accent} onPress={() => router.push(tile.route as never)} />
        ))}
      </View>

      <SectionTitle>Upcoming at {session?.tenantName ?? 'church'}</SectionTitle>
      {summary?.events?.length ? (
        <AppCard>
          {summary.events.map((event) => (
            <ListRow
              key={event.id}
              title={event.title}
              subtitle={`${formatDate(event.startsAt)}${event.location ? ` · ${event.location}` : ''}`}
              right={<Badge text={event.category} tone="accent" />}
            />
          ))}
        </AppCard>
      ) : (
        <EmptyState text="No upcoming events — check back soon." />
      )}

      <SectionTitle>Announcements</SectionTitle>
      {summary?.announcements?.length ? (
        <AppCard>
          {summary.announcements.map((a) => (
            <View key={a.id} style={styles.announcement}>
              <Text style={styles.announcementTitle}>{a.title}</Text>
              <Text style={typography.small}>{a.body}</Text>
            </View>
          ))}
        </AppCard>
      ) : (
        <EmptyState text="No announcements right now." />
      )}
    </Screen>
  );
}

function QuickTile({ label, accent, onPress }: { label: string; accent: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.7 : 1 }]}>
      <View style={[styles.tileDot, { backgroundColor: accent }]} />
      <Text style={styles.tileLabel}>{label}</Text>
    </Pressable>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function formatServiceWhen(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroHello: { ...typography.small },
  heroName: { fontSize: 22, fontWeight: '800', color: palette.text },
  heroTagline: { ...typography.small, fontStyle: 'italic', marginTop: 2 },
  bell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextService: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  nextServiceIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextServiceLabel: { ...typography.small, textTransform: 'uppercase', letterSpacing: 0.5 },
  nextServiceTitle: { fontSize: 17, fontWeight: '800', color: palette.navy },
  nextServiceLink: { color: palette.navy, fontWeight: '700', fontSize: 13 },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    width: '31%',
    flexGrow: 1,
    backgroundColor: palette.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.greyLight,
    padding: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
  },
  tileDot: { width: 12, height: 12, borderRadius: 6 },
  tileLabel: { fontSize: 13, fontWeight: '600', color: palette.text },
  announcement: { gap: 4, paddingVertical: spacing.sm },
  announcementTitle: { fontWeight: '700', fontSize: 15, color: palette.text },
});
