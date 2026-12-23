import { useCallback, useEffect, useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';
import { useAuth } from '../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Field, ListRow, PrimaryButton, Screen, SectionTitle } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

interface DataRequest {
  id: string;
  requestType: string;
  status: string;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface MfaState {
  enabled: boolean;
  pending: boolean;
  backupCodesRemaining: number;
}

/**
 * Screen 30 — Settings: privacy, data rights, account security and account.
 * Account deletion is a request workflow (Google Play / App Store compliant):
 * the member submits it here, and the church processes it with human review.
 */
export default function Settings() {
  const { api, session, signOut } = useAuth();
  const [requests, setRequests] = useState<DataRequest[]>([]);
  const [error, setError] = useState('');
  const [mfa, setMfa] = useState<MfaState | null>(null);
  /** Enrollment: secret to type into the authenticator app + confirm code. */
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [dataRequests, mfaStatus] = await Promise.all([
        api.me.myDataRequests(),
        api.auth.mfaStatus().catch(() => null),
      ]);
      setRequests(dataRequests.items);
      if (mfaStatus) setMfa(mfaStatus);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your requests.');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startMfaEnrollment() {
    setBusy(true);
    setError('');
    try {
      const enrollment = await api.auth.mfaEnroll();
      setEnrollSecret(enrollment.secret);
      Alert.alert(
        'Add the key to your app',
        'Open Google Authenticator, Authy or 1Password, choose “Add account”, and enter this key (or scan the QR shown on the web portal). Then confirm below.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start setup.');
    } finally {
      setBusy(false);
    }
  }

  async function activateMfa() {
    if (!enrollSecret) return;
    setBusy(true);
    setError('');
    try {
      const { backupCodes: codes } = await api.auth.mfaActivate({ code: code.trim() });
      setCode('');
      setEnrollSecret(null);
      setBackupCodes(codes);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not match.');
    } finally {
      setBusy(false);
    }
  }

  async function shareBackupCodes() {
    if (!backupCodes) return;
    try {
      await Share.share({ message: backupCodes.join('\n') });
    } catch {
      // sharing is optional — the codes stay on screen
    }
  }

  /** Inline disable form (cross-platform — Alert.prompt is iOS-only). */
  const [disabling, setDisabling] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');

  async function disableMfa() {
    setBusy(true);
    setError('');
    try {
      await api.auth.mfaDisable({ password: disablePassword, code: disableCode.trim() });
      setDisabling(false);
      setDisablePassword('');
      setDisableCode('');
      await load();
      Alert.alert('Two-factor off', 'Sign-in now uses your password only.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not turn off two-factor.');
    } finally {
      setBusy(false);
    }
  }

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

      <SectionTitle>Sign-in security</SectionTitle>
      <AppCard>
        <ListRow
          title="Two-factor authentication"
          subtitle={
            mfa?.enabled
              ? `On · ${mfa.backupCodesRemaining} unused backup ${mfa.backupCodesRemaining === 1 ? 'code' : 'codes'}`
              : 'Off — your password alone protects your account'
          }
          right={mfa?.enabled ? <Badge text="on" tone="success" /> : <Badge text="off" tone="neutral" />}
        />
        {mfa && !mfa.enabled && !enrollSecret ? (
          <View style={{ paddingVertical: spacing.md, gap: spacing.md }}>
            <PrimaryButton title="Turn on two-factor" onPress={() => void startMfaEnrollment()} busy={busy} />
            <Text style={typography.small}>
              Uses a 6-digit code from Google Authenticator, Authy or 1Password each time you sign in.
            </Text>
          </View>
        ) : null}
        {enrollSecret ? (
          <View style={{ paddingVertical: spacing.md, gap: spacing.md }}>
            <Text style={typography.small}>
              Enter this key in your authenticator app (Add account → Enter key), then confirm the code it shows:
            </Text>
            <Text style={styles.secret}>{enrollSecret}</Text>
            <Field label="Verification code" value={code} onChangeText={(text) => setCode(text.toUpperCase())} placeholder="123456" autoCapitalize="characters" />
            <PrimaryButton title="Confirm and finish" onPress={() => void activateMfa()} busy={busy} disabled={code.trim().length < 6} />
          </View>
        ) : null}
        {backupCodes ? (
          <View style={{ paddingVertical: spacing.md, gap: spacing.sm }}>
            <Text style={typography.small}>
              Save these backup codes — each signs you in once if you lose your phone. They will not be shown again.
            </Text>
            {backupCodes.map((backupCode) => (
              <Text key={backupCode} style={styles.secret}>
                {backupCode}
              </Text>
            ))}
            <PrimaryButton title="Share codes" onPress={() => void shareBackupCodes()} />
            <PrimaryButton title="Done — I saved them" onPress={() => setBackupCodes(null)} />
          </View>
        ) : null}
        {mfa?.enabled && !disabling ? (
          <ListRow title="Turn off two-factor" subtitle="Requires your password and a current code" onPress={() => setDisabling(true)} />
        ) : null}
        {disabling ? (
          <View style={{ paddingVertical: spacing.md, gap: spacing.md }}>
            <Field label="Password" value={disablePassword} onChangeText={setDisablePassword} secureTextEntry />
            <Field label="Current code" value={disableCode} onChangeText={(text) => setDisableCode(text.toUpperCase())} placeholder="123456" autoCapitalize="characters" />
            <PrimaryButton title="Turn off" onPress={() => void disableMfa()} busy={busy} disabled={!disablePassword || disableCode.trim().length < 6} />
            <PrimaryButton title="Cancel" onPress={() => setDisabling(false)} />
          </View>
        ) : null}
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
  secret: {
    ...typography.small,
    fontFamily: 'monospace' as const,
    letterSpacing: 1,
    color: palette.navy,
    backgroundColor: palette.greyLight,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    overflow: 'hidden' as const,
  },
};
