import { resolvePublicTenant, settingsOf } from '@/lib/tenant';

export const metadata = { title: 'Account deletion' };

/**
 * App-store compliance: the web resource for account-deletion requests.
 * Members can also start deletion from inside the app (Settings → Request
 * account deletion), which creates a tracked data-subject request.
 */
export default async function AccountDeletionPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const name = tenant.info?.tenant.name ?? 'Our church';

  return (
    <div className="max-w-3xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Request account deletion</h1>

      <div className="mt-6 space-y-5 text-sm leading-relaxed text-[var(--cc-text-muted)]">
        <p>
          If you have a {name} member account (in the app or on this website), you can request deletion of
          your account and personal data at any time. There are two ways to do it:
        </p>

        <div className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-5">
          <p className="font-semibold text-[var(--cc-text)]">Option 1 — in the app (fastest)</p>
          <p className="mt-2">
            Open the member app and go to <strong>Settings → Request account deletion</strong>. The request
            is tracked, and you can follow its status under Settings → My requests.
          </p>
        </div>

        <div className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-5">
          <p className="font-semibold text-[var(--cc-text)]">Option 2 — through the church office</p>
          <p className="mt-2">
            Write to{' '}
            <a href={`mailto:${settings.contactEmail ?? ''}`} className="underline" style={{ color: 'var(--tenant-accent)' }}>
              {settings.contactEmail ?? 'the church office'}
            </a>{' '}
            from the email registered on your account, or speak to any pastor. Please include your full
            name so we can find your record.
          </p>
        </div>

        <div>
          <h2 className="font-heading text-lg font-semibold text-[var(--cc-text)]">What happens next</h2>
          <ul className="mt-2 list-disc pl-5 space-y-1">
            <li>Your request is logged and handled by the church office, who will confirm with you.</li>
            <li>
              Your account, profile and app data are deleted. Some records may be retained in anonymized
              form where the law or legitimate church record-keeping requires it (for example, financial
              audit trails) — these retain no personal identifiers.
            </li>
            <li>Deletion is permanent and cannot be undone.</li>
          </ul>
        </div>

        <p>
          You may also request a copy of your data or a correction at any time using the same channels.
          See our <a href="/privacy" className="underline" style={{ color: 'var(--tenant-accent)' }}>privacy policy</a> for
          the full details.
        </p>
      </div>
    </div>
  );
}
