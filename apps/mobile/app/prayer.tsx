import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Field, PrimaryButton, Screen, SectionTitle } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

interface PrayerItem {
  id: string;
  title: string;
  content: string;
  status: string;
  prayedForCount: number;
  createdAt: string;
}

/** Screens 22 — Prayer: submit requests and follow them. */
export default function Prayer() {
  const { api } = useAuth();
  const [items, setItems] = useState<PrayerItem[] | null>(null);
  const [content, setContent] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.me.myPrayer();
      setItems(result.items);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load prayer requests.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await api.me.createPrayer({ content, isAnonymous: anonymous });
      setContent('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit your request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <AppCard>
        <SectionTitle>Submit a prayer request</SectionTitle>
        <Field
          label="Your request"
          value={content}
          onChangeText={setContent}
          placeholder="Share as much or as little as you wish…"
          multiline
        />
        <View style={styles.switchRow}>
          <Text style={typography.small}>Submit anonymously</Text>
          <Switch value={anonymous} onValueChange={setAnonymous} trackColor={{ true: palette.navy }} />
        </View>
        <PrimaryButton title="Send request" onPress={submit} busy={busy} disabled={content.trim().length < 5} />
        <Text style={typography.small}>
          Requests are visible to your church&apos;s prayer team and members according to your church&apos;s settings.
        </Text>
      </AppCard>

      <ErrorBanner message={error} />
      <SectionTitle>My requests</SectionTitle>
      {items === null ? null : items.length === 0 ? (
        <EmptyState text="You have not submitted any prayer requests yet." />
      ) : (
        <AppCard>
          {items.map((item) => (
            <View key={item.id} style={styles.item}>
              <Text style={styles.itemTitle}>{item.title}</Text>
              <Text style={typography.body}>{item.content}</Text>
              <View style={styles.itemMeta}>
                <Badge text={item.status} tone={item.status === 'answered' ? 'success' : 'warning'} />
                <Text style={typography.small}>
                  {new Date(item.createdAt).toLocaleDateString()} · prayed for {item.prayedForCount}×
                </Text>
              </View>
            </View>
          ))}
        </AppCard>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  item: { gap: 6, paddingVertical: spacing.md },
  itemTitle: { fontWeight: '700', fontSize: 15, color: palette.text },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: 4 },
});
