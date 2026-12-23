import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { AppCard, EmptyState, ErrorBanner, PrimaryButton, Screen, SectionTitle } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

interface ReadingPlan {
  id: string;
  title: string;
  description: string | null;
  durationDays: number;
  completedDays: number;
}

/** Screens 10–12 — Bible: reading plans, daily progress, devotionals. */
export default function Bible() {
  const { api } = useAuth();
  const [plans, setPlans] = useState<ReadingPlan[]>([]);
  const [error, setError] = useState('');
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.me.readingPlans();
      setPlans(data.items);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load reading plans.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function completeDay(plan: ReadingPlan) {
    const nextDay = Math.min(plan.completedDays + 1, plan.durationDays);
    if (nextDay < 1) return;
    setBusyPlan(plan.id);
    try {
      await api.me.completeReadingDay(plan.id, nextDay);
      await load();
    } catch (err) {
      Alert.alert('Could not save', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusyPlan(null);
    }
  }

  return (
    <Screen>
      <View>
        <Text style={styles.verse}>&ldquo;Your word is a lamp to my feet and a light to my path.&rdquo;</Text>
        <Text style={styles.verseRef}>Psalm 119:105</Text>
      </View>
      <ErrorBanner message={error} />
      <SectionTitle>Reading plans</SectionTitle>
      {plans.length === 0 ? (
        <EmptyState text="Your church has not published reading plans yet." />
      ) : (
        plans.map((plan) => {
          const pct = plan.durationDays > 0 ? Math.round((plan.completedDays / plan.durationDays) * 100) : 0;
          const done = plan.completedDays >= plan.durationDays;
          return (
            <AppCard key={plan.id}>
              <Text style={styles.planTitle}>{plan.title}</Text>
              {plan.description ? <Text style={typography.small}>{plan.description}</Text> : null}
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
              </View>
              <Text style={typography.small}>
                {plan.completedDays} of {plan.durationDays} days · {pct}%
              </Text>
              <PrimaryButton
                title={done ? 'Plan complete — well done!' : `Mark day ${Math.min(plan.completedDays + 1, plan.durationDays)} complete`}
                onPress={() => void completeDay(plan)}
                busy={busyPlan === plan.id}
                disabled={done}
              />
            </AppCard>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  verse: { fontSize: 18, fontStyle: 'italic', color: palette.text, lineHeight: 28 },
  verseRef: { ...typography.small, marginTop: spacing.sm },
  planTitle: { fontSize: 17, fontWeight: '700', color: palette.text },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: palette.greyLight,
    overflow: 'hidden',
    marginVertical: spacing.sm,
  },
  progressFill: { height: 8, backgroundColor: palette.gold },
});
