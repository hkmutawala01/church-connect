import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Screen, SectionTitle } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

interface ProfileData {
  id: string;
  membershipNumber: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  status: string;
  joinedAt: string | null;
}

/** Screen 07 — member profile. */
export default function Profile() {
  const { api } = useAuth();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.me.profile();
      setProfile(result);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your profile.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen>
      <ErrorBanner message={error} />
      {!profile ? null : (
        <>
          <AppCard>
            <Text style={styles.name}>
              {profile.firstName} {profile.lastName}
            </Text>
            <Badge text={profile.status.replace(/_/g, ' ')} tone="success" />
            <View style={styles.grid}>
              <Row label="Member number" value={profile.membershipNumber} />
              <Row label="Email" value={profile.email ?? '—'} />
              <Row label="Phone" value={profile.phone ?? '—'} />
              <Row label="Member since" value={profile.joinedAt ?? '—'} />
            </View>
          </AppCard>
          <SectionTitle>Family &amp; privacy</SectionTitle>
          <AppCard>
            <Text style={typography.small}>
              Family relationships, contact details and privacy preferences are managed by your church office. Contact them
              to update your record — this keeps the membership directory accurate for everyone.
            </Text>
          </AppCard>
        </>
      )}
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={typography.small}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = {
  name: { fontSize: 22, fontWeight: '800' as const, color: palette.text },
  grid: { gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: 'row' as const, justifyContent: 'space-between' as const },
  value: { fontWeight: '600' as const, color: palette.text, fontSize: 14 },
};
