import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { AppCard, Badge, EmptyState, ErrorBanner, Field, PrimaryButton, Screen, SectionTitle } from '../../src/components/ui';
import { palette, spacing, typography } from '../../src/lib/theme';

interface GivingData {
  funds: { id: string; name: string; description: string | null }[];
  donations: {
    id: string;
    amount: string;
    currency: string;
    channel: string;
    donationDate: string;
    status: string;
    fundName: string | null;
    receiptNumber: string | null;
  }[];
  yearTotal: string;
}

type FlowState =
  | { phase: 'idle' }
  | { phase: 'waiting'; paymentId: string; mode: 'live' | 'simulated' }
  | { phase: 'done'; receiptNumber: string | null }
  | { phase: 'failed'; reason: string };

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 120_000;

/**
 * Screens 24–25 — Giving: choose a fund, give via M-Pesa STK push, watch the
 * payment confirm, and review personal receipts.
 *
 * The gift starts PENDING on the server and is only completed — receipt
 * issued, ledger entry posted — when the payment provider confirms. The app
 * polls the payment status and never trusts its own assumption of success.
 */
export default function Give() {
  const { api } = useAuth();
  const [data, setData] = useState<GivingData | null>(null);
  const [fundId, setFundId] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flow, setFlow] = useState<FlowState>({ phase: 'idle' });
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.me.myGiving();
      setData(result);
      if (!fundId && result.funds.length > 0) setFundId(result.funds[0].id);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load giving.');
    }
  }, [api, fundId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Stop any pending poll when the screen unmounts.
  useEffect(() => {
    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, []);

  function poll(paymentId: string, deadline: number) {
    pollTimer.current = setTimeout(async () => {
      try {
        const status = await api.me.paymentStatus(paymentId);
        if (status.status === 'completed') {
          setFlow({ phase: 'done', receiptNumber: null });
          setAmount('');
          await load();
          return;
        }
        if (status.status === 'failed') {
          setFlow({ phase: 'failed', reason: 'The M-Pesa payment was not completed. No money was moved.' });
          return;
        }
        if (Date.now() > deadline) {
          setFlow({
            phase: 'failed',
            reason: 'Confirmation is taking longer than usual. If you completed the prompt, your gift will appear in history shortly.',
          });
          return;
        }
        poll(paymentId, deadline);
      } catch {
        if (Date.now() > deadline) {
          setFlow({ phase: 'failed', reason: 'Could not reach the server to confirm the payment.' });
          return;
        }
        poll(paymentId, deadline);
      }
    }, POLL_INTERVAL_MS);
  }

  async function give() {
    setBusy(true);
    setError('');
    setFlow({ phase: 'idle' });
    try {
      const result = await api.me.give({ fundId, amount, phone });
      setFlow({ phase: 'waiting', paymentId: result.paymentId, mode: result.mode });
      poll(result.paymentId, Date.now() + POLL_TIMEOUT_MS);
    } catch (err) {
      Alert.alert('Could not start the payment', err instanceof Error ? err.message : 'Please try again.');
      setFlow({ phase: 'idle' });
    } finally {
      setBusy(false);
    }
  }

  const currency = 'KES';
  const waiting = flow.phase === 'waiting';

  return (
    <Screen>
      <AppCard>
        <Text style={styles.yearTotalLabel}>Given this year</Text>
        <Text style={styles.yearTotal}>
          {currency} {data?.yearTotal ?? '0.00'}
        </Text>
        <Text style={typography.small}>
          Every confirmed gift is receipted and recorded in the church ledger. Statements are available on request.
        </Text>
      </AppCard>

      <ErrorBanner message={error} />

      {data && data.funds.length > 0 ? (
        <AppCard>
          <SectionTitle>Give now</SectionTitle>
          <Text style={typography.small}>Fund</Text>
          <View style={styles.fundList}>
            {data.funds.map((fund) => (
              <FundChip
                key={fund.id}
                label={fund.name}
                selected={fundId === fund.id}
                onPress={() => setFundId(fund.id)}
              />
            ))}
          </View>
          <Field
            label={`Amount (${currency})`}
            value={amount}
            onChangeText={setAmount}
            placeholder="e.g. 500"
            keyboardType="numeric"
          />
          <Field
            label="M-Pesa phone number"
            value={phone}
            onChangeText={setPhone}
            placeholder="e.g. 0712 345 678"
            keyboardType="phone-pad"
          />
          <PrimaryButton
            title={waiting ? 'Waiting for M-Pesa confirmation…' : 'Give via M-Pesa'}
            onPress={give}
            busy={busy || waiting}
            disabled={
              waiting ||
              !fundId ||
              phone.replace(/\D+/g, '').length < 10 ||
              !/^\d+(\.\d{1,2})?$/.test(amount) ||
              Number(amount) <= 0
            }
          />
          <Text style={typography.small}>
            You will receive an M-Pesa prompt on your phone. Enter your PIN to confirm — your gift is recorded once the
            payment is confirmed, never before.
          </Text>
          {flow.phase === 'waiting' && flow.mode === 'simulated' ? (
            <Badge text="Simulated provider (no live M-Pesa credentials configured)" tone="accent" />
          ) : null}
          {flow.phase === 'done' ? <Badge text="Gift confirmed — receipt issued" tone="success" /> : null}
          {flow.phase === 'failed' ? <Badge text={flow.reason} tone="warning" /> : null}
        </AppCard>
      ) : (
        <EmptyState text="Giving funds are not configured yet." />
      )}

      <SectionTitle>Giving history</SectionTitle>
      {data && data.donations.length > 0 ? (
        <AppCard>
          {data.donations.map((donation) => (
            <View key={donation.id} style={styles.donationRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.donationFund}>{donation.fundName ?? 'Giving'}</Text>
                <Text style={typography.small}>
                  {donation.donationDate} · {donation.channel.replace('_', ' ')}
                  {donation.status !== 'completed' ? ` · ${donation.status}` : ''}
                  {donation.receiptNumber ? ` · ${donation.receiptNumber}` : ''}
                </Text>
              </View>
              <Text style={styles.donationAmount}>
                {donation.currency} {donation.amount}
              </Text>
            </View>
          ))}
        </AppCard>
      ) : (
        <EmptyState text="No giving records yet — your first gift will appear here." />
      )}
    </Screen>
  );
}

function FundChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Text
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  yearTotalLabel: { ...typography.small, textTransform: 'uppercase', letterSpacing: 0.5 },
  yearTotal: { fontSize: 32, fontWeight: '800', color: palette.navy },
  fundList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderWidth: 1,
    borderColor: palette.greyLight,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    fontSize: 14,
    color: palette.text,
    overflow: 'hidden',
  },
  chipSelected: { backgroundColor: palette.navy, borderColor: palette.navy, color: palette.white },
  donationRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.md },
  donationFund: { fontWeight: '700', fontSize: 15, color: palette.text },
  donationAmount: { fontWeight: '800', fontSize: 15, color: palette.navy },
});
