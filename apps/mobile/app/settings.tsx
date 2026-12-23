import { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, ListRow, Screen, SectionTitle } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

interface DataRequest {
  id: string;
  requestType: string;
  status: string;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/**
 * Screen 30 — Settings: privacy, data rights and account. Account deletion
 * is a request workflow (Google Play / App Store compliant): the member
 * submits it here, and the church processes it with human review.
 */
export default function Settings() {
  const { api, session, signOut } = useAuth();
  const [requests, setRequests] = useState<DataRequest[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.me.myDataRequests();
      setRequests(result.items);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your requests.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function requestDeletion() {
    Alert.alert(
      'Request account deletion',
      'Your church will be notified to delete your account and personal data. Some records may be retained where the law requires it. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit request',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.me.createDataRequest({ requestType: 'account_deletion' });
              await load();
              Alert.alert('Request submitted', 'Your church office will process it and confirm with you.');
            } catch (err) {
              Alert.alert('Failed', err instanceof Error ? err.message : 'Please try again.');
            }
          },
        },
      ],
    );
  }

  async function requestExport() {
    try {
      await api.me.createDataRequest({ requestType: 'data_export' });
      await load();
      Alert.alert('Request submitted', 'Your data export will be prepared and shared with you.');
    } catch (err) {
      Alert.alert('Failed', err instanceof Error ? err.message : 'Please try again.');
    }
  }

  return (
    <Screen>
      <AppCard>
        <SectionTitle>Church</SectionTitle>
        <ListRow title={session?.tenantName ?? 'No church'} subtitle={`Signed in as ${session?.email}`} />
      </AppCard>

      <SectionTitle>Privacy &amp; data</SectionTitle>
      <AppCard>
        <ListRow title="Export my data" subtitle="Receive a copy of the personal data we hold" onPress={() => void requestExport()} />
        <ListRow title="Request account deletion" subtitle="Ask your church to delete your account and data" onPress={() => void requestDeletion()} />
        <Text style={typography.small}>
          You will stay signed in until the church completes your request and confirms with you.
        </Text>
      </AppCard>

      <ErrorBanner message={error} />

      <SectionTitle>My requests</SectionTitle>
      {requests.length === 0 ? (
        <EmptyState text="No data requests yet." />
      ) : (
        <AppCard>
          {requests.map((request) => (
            <ListRow
              key={request.id}
              title={request.requestType.replace(/_/g, ' ')}
              subtitle={`${new Date(request.createdAt).toLocaleDateString()} · ${request.status.replace(/_/g, ' ')}`}
              right={<Badge text={request.status === 'completed' ? 'done' : request.status} tone={request.status === 'completed' ? 'success' : 'warning'} />}
            />
          ))}
        </AppCard>
      )}

      <AppCard>
        <ListRow title="Sign out" onPress={() => void signOut()} />
      </AppCard>

      <Text style={styles.version}>Church Connect member app · v0.1.0</Text>
    </Screen>
  );
}

const styles = {
  version: { ...typography.small, textAlign: 'center' as const, color: palette.grey, paddingVertical: spacing.lg },
};
