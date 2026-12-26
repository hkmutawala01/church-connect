import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PageHeader } from '@church-connect/ui';
import { MfaWizard } from './mfa-wizard';
import { ChangePasswordCard } from './change-password-card';

export const metadata = { title: 'Account security' };

/**
 * Per-USER security settings (independent of any tenant): TOTP two-factor
 * authentication, backup codes, and — over time — session management.
 * Accessible from every portal via the key icon next to the user chip.
 */
export default async function AccountSecurityPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/account/security');

  return (
    <div className="min-h-screen bg-[var(--cc-bg)]">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <a href="/" className="text-sm text-[var(--cc-text-muted)] hover:text-brand transition">
          ← Back
        </a>
        <PageHeader
          title="Account security"
          description={`Password and two-factor authentication for ${session.user.email}. Protects sign-in on the web portal and the mobile app.`}
        />
        <MfaWizard />
        <ChangePasswordCard />
      </main>
    </div>
  );
}
