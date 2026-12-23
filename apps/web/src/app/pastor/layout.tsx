import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PortalShell, type PortalNavItem } from '@/components/portal-shell';

export const metadata = { title: 'Pastoral leadership' };

const NAV: PortalNavItem[] = [
  { href: '/pastor', label: 'Overview', icon: 'dashboard' },
];

export default async function PastorLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor');

  const permissions = session.permissions ?? [];
  const hasPastoralAccess =
    permissions.includes('pastoral:read') || permissions.includes('prayer:write');
  if (!session.membership || !hasPastoralAccess) {
    redirect('/login?denied=pastor');
  }

  return (
    <PortalShell
      variant="pastor"
      portalTitle="Pastoral leadership"
      tenantName={session.membership?.tenant.name ?? null}
      userName={session.user.name}
      userEmail={session.user.email}
      nav={NAV}
    >
      {children}
    </PortalShell>
  );
}
