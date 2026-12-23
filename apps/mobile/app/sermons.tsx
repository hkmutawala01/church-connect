import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/lib/auth';
import { API_BASE_URL } from '../src/lib/api';
import { cacheGet, cachePut, scopedKey } from '../src/lib/offline';
import { AppCard, Badge, EmptyState, ErrorBanner, ListRow, Screen } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

interface SermonItem {
  id: string;
  title: string;
  description: string | null;
  scriptureRef: string | null;
  preachedAt: string;
  durationSeconds: number | null;
  speakerName: string | null;
  audioUrl: string | null;
}

/** Screen 13 — Sermons: browse the published archive (offline-cached). */
export default function Sermons() {
  const { api, session } = useAuth();
  const router = useRouter();
  const [sermons, setSermons] = useState<SermonItem[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const slug = session?.tenantSlug;
    if (!slug) {
      setError('No church selected.');
      return;
    }
    const cacheKey = scopedKey(session, `sermons.${slug}`);
    try {
      const result = await api.public.tenantSermons(slug);
      setSermons(result.items);
      setOffline(false);
      await cachePut(cacheKey, result.items);
    } catch {
      const cached = await cacheGet<SermonItem[]>(cacheKey);
      if (cached) {
        setSermons(cached);
        setOffline(true);
      } else {
        setError('Could not load sermons.');
      }
    }
  }, [api, session]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen>
      {offline ? <Badge text="Offline copy" tone="warning" /> : null}
      <ErrorBanner message={error} />
      {sermons === null ? null : sermons.length === 0 ? (
        <EmptyState text="No sermons published yet." />
      ) : (
        <AppCard>
          {sermons.map((sermon) => (
            <ListRow
              key={sermon.id}
              title={sermon.title}
              subtitle={`${new Date(sermon.preachedAt).toLocaleDateString()} · ${sermon.scriptureRef ?? ''}${
                sermon.speakerName ? ` · ${sermon.speakerName}` : ''
              }`}
              right={sermon.audioUrl ? <Badge text="Listen" tone="accent" /> : null}
              onPress={() =>
                router.push({
                  pathname: '/sermon-player',
                  params: {
                    id: sermon.id,
                    title: sermon.title,
                    speaker: sermon.speakerName ?? '',
                    scripture: sermon.scriptureRef ?? '',
                    audioUrl: sermon.audioUrl ? `${API_BASE_URL}${sermon.audioUrl}` : '',
                  },
                })
              }
            />
          ))}
        </AppCard>
      )}
      <Text style={styles.note}>Streaming requires a connection; your list stays available offline.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { ...typography.small, textAlign: 'center', color: palette.grey },
});
