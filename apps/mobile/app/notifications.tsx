import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Screen } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Screen 28 — Notifications: announcements and alerts. */
export default function Notifications() {
  const { api } = useAuth();
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.me.notifications();
      setItems(result.items);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load notifications.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    try {
      await api.me.markNotificationRead(id);
      await load();
    } catch {
      // non-fatal
    }
  }

  return (
    <Screen>
      <ErrorBanner message={error} />
      {items === null ? null : items.length === 0 ? (
        <EmptyState text="No notifications yet." />
      ) : (
        <AppCard>
          {items.map((item) => (
            <View key={item.id} style={styles.item}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, !item.readAt && styles.unread]}>{item.title}</Text>
                {item.body ? <Text style={typography.body}>{item.body}</Text> : null}
                <Text style={typography.small}>{new Date(item.createdAt).toLocaleString()}</Text>
              </View>
              {item.readAt ? <Badge text="read" /> : (
                <Text style={styles.markRead} onPress={() => void markRead(item.id)}>
                  Mark read
                </Text>
              )}
            </View>
          ))}
        </AppCard>
      )}
    </Screen>
  );
}

const styles = {
  item: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: spacing.md, paddingVertical: spacing.md },
  title: { fontWeight: '700' as const, fontSize: 15, color: palette.text },
  unread: { color: palette.navy },
  markRead: { color: palette.gold, fontWeight: '700' as const, fontSize: 13 },
};
