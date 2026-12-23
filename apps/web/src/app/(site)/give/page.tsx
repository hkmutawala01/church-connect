import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { buttonClasses } from '@church-connect/ui';
import { HandCoins, ShieldCheck, Smartphone } from 'lucide-react';

export const metadata = { title: 'Give' };

export default async function GivePage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const info = tenant.info;
  const giving = settings.giving;
  const currency = info?.tenant.currency ?? 'KES';

  return (
    <div className="max-w-4xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Give</h1>
      <p className="mt-3 max-w-2xl text-[var(--cc-text-muted)]">
        Every gift — tithe, offering or a contribution to a specific project — is prayerfully received and
        faithfully accounted for.
      </p>

      <div className="mt-10 grid gap-6 md:grid-cols-2">
        {giving?.paybillNumber ? (
          <div className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6">
            <Smartphone className="text-[var(--tenant-accent)]" size={24} />
            <h2 className="mt-3 font-heading text-lg font-semibold">Mobile money</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--cc-text-muted)]">Paybill number</dt>
                <dd className="font-mono font-semibold">{giving.paybillNumber}</dd>
              </div>
              {giving.accountName ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--cc-text-muted)]">Account</dt>
                  <dd className="font-mono font-semibold">{giving.accountName}</dd>
                </div>
              ) : null}
            </dl>
            {giving.instructions ? (
              <p className="mt-4 text-sm text-[var(--cc-text-muted)]">{giving.instructions}</p>
            ) : null}
          </div>
        ) : null}

        <div className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6">
          <HandCoins className="text-[var(--tenant-accent)]" size={24} />
          <h2 className="mt-3 font-heading text-lg font-semibold">Give in the member app</h2>
          <p className="mt-2 text-sm text-[var(--cc-text-muted)]">
            Members can give securely to any fund, receive instant receipts and review their giving
            history at any time.
          </p>
          <a href="/login" className={`${buttonClasses('outline')} mt-4`}>
            Sign in to give
          </a>
        </div>
      </div>

      <div className="mt-6 flex items-start gap-3 rounded-[var(--cc-radius-lg)] bg-[var(--cc-muted)] p-5 text-sm text-[var(--cc-text-muted)]">
        <ShieldCheck size={18} className="mt-0.5 shrink-0" />
        <p>
          All contributions are recorded in a double-entry ledger and reconciled by the church treasury
          team. Financial records are restricted to authorized finance roles. Amounts are processed in{' '}
          {currency}. If you need a giving statement, contact {settings.contactEmail ?? 'the church office'}.
        </p>
      </div>
    </div>
  );
}
