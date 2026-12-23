import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PortalShell, type PortalNavItem } from '@/components/portal-shell';

export const metadata = { title: 'Administration' };

const NAV: PortalNavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: 'dashboard' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin');

  const permissions = session.permissions ?? [];
  const hasAdminAccess =
    permissions.includes('members:read') ||
    permissions.includes('settings:read') ||
    permissions.includes('attendance:write') ||
    permissions.includes('giving:read');
  if (!session.membership || !hasAdminAccess) {
    redirect('/login?denied=admin');
  }

  return (
    <PortalShell
      variant="admin"
      portalTitle="Church administration"
      tenantName={session.membership?.tenant.name ?? null}
      userName={session.user.name}
      userEmail={session.user.email}
      nav={NAV}
    >
      {children}
    </PortalShell>
  );
}
