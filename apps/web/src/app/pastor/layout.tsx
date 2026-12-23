import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PortalShell, type PortalNavItem } from '@/components/portal-shell';

export const metadata = { title: 'Pastoral leadership' };

export default async function PastorLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor');

  const permissions = session.permissions ?? [];
  const hasPastoralAccess =
    permissions.includes('pastoral:read') || permissions.includes('prayer:write');
  if (!session.membership || !hasPastoralAccess) {
    redirect('/login?denied=pastor');
  }

  const allNav: (PortalNavItem & { permission: string })[] = [
    { href: '/pastor', label: 'Overview', icon: 'dashboard', permission: '' },
    { href: '/pastor/prayer', label: 'Prayer', icon: 'prayer', permission: 'prayer:read' },
    { href: '/pastor/care', label: 'Pastoral care', icon: 'pastoral', permission: 'pastoral:read' },
    { href: '/pastor/welfare', label: 'Welfare', icon: 'welfare', permission: 'welfare:read' },
  ];
  const nav = allNav.filter((item) => !item.permission || permissions.includes(item.permission));

  return (
    <PortalShell
      variant="pastor"
      portalTitle="Pastoral leadership"
      tenantName={session.membership?.tenant.name ?? null}
      userName={session.user.name}
      userEmail={session.user.email}
      nav={nav}
    >
      {children}
    </PortalShell>
  );
}
