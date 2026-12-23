import { resolvePublicTenant, settingsOf } from '@/lib/tenant';

export const metadata = { title: 'Privacy policy' };

export default async function PrivacyPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const name = tenant.info?.tenant.name ?? 'Our church';
  const contact = settings.contactEmail ?? 'the church office';

  return (
    <div className="max-w-3xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Privacy policy</h1>

      <div className="mt-6 space-y-5 text-sm leading-relaxed text-[var(--cc-text-muted)]">
        <p>
          {name} respects your privacy and handles personal data as a sacred trust. This policy explains
          what we collect through this website and the church platform, why we collect it, and the choices
          you have.
        </p>

        <div>
          <h2 className="font-heading text-lg font-semibold text-[var(--cc-text)]">What we collect</h2>
          <ul className="mt-2 list-disc pl-5 space-y-1">
            <li>Visitor registrations: your name and, if you share them, your phone number, email and any note you write.</li>
            <li>Prayer requests: the request text you submit, and whether you chose to remain anonymous.</li>
            <li>Member accounts (for signed-in users): profile details, service attendance, giving records and ministry involvement, as provided by you or recorded through normal church activities.</li>
            <li>Technical logs required to keep the service secure and available.</li>
          </ul>
        </div>

        <div>
          <h2 className="font-heading text-lg font-semibold text-[var(--cc-text)]">How we use it</h2>
          <p className="mt-2">
            Data is used only for pastoral care, church administration, communication you have not opted
            out of, and legally required record keeping. We never sell personal data, and we do not share
            it with third parties for marketing.
          </p>
        </div>

        <div>
          <h2 className="font-heading text-lg font-semibold text-[var(--cc-text)]">Access domains</h2>
          <p className="mt-2">
            Sensitive records — including giving histories, pastoral case notes, welfare records and
            children&apos;s ministry information — are stored in separately protected access domains and are
            visible only to explicitly authorized roles.
          </p>
        </div>

        <div>
          <h2 className="font-heading text-lg font-semibold text-[var(--cc-text)]">Retention and your rights</h2>
          <p className="mt-2">
            You may request a copy of your data, correction of inaccurate data, or deletion of your account
            and personal data at any time — see{' '}
            <a href="/account-deletion" className="underline" style={{ color: 'var(--tenant-accent)' }}>
              how to request account deletion
            </a>{' '}
            or contact {contact}. We honour account-deletion requests in line with applicable
            data-protection law, subject to record-keeping obligations that apply to the church.
          </p>
        </div>

        {settings.privacyNote ? (
          <div className="rounded-[var(--cc-radius-lg)] bg-[var(--cc-muted)] p-5">
            <p className="font-semibold text-[var(--cc-text)]">A note from {name}</p>
            <p className="mt-2">{settings.privacyNote}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
