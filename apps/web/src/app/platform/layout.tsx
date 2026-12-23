import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PortalShell, type PortalNavItem } from '@/components/portal-shell';

export const metadata = { title: 'Platform console' };

const NAV: PortalNavItem[] = [
  { href: '/platform', label: 'Overview', icon: 'dashboard' },
  { href: '/platform/tenants', label: 'Churches', icon: 'tenants' },
  { href: '/platform/plans', label: 'Plans', icon: 'reports' },
  { href: '/platform/billing', label: 'Billing', icon: 'giving' },
  { href: '/platform/audit', label: 'Audit log', icon: 'prayer' },
];

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/platform');

  if (!session.user.isPlatformUser) {
    redirect('/login?denied=platform');
  }

  return (
    <PortalShell
      variant="platform"
      portalTitle="Platform console"
      tenantName="Church Connect"
      userName={session.user.name}
      userEmail={session.user.email}
      nav={NAV}
    >
      {children}
    </PortalShell>
  );
}
