import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PortalShell, type PortalNavItem } from '@/components/portal-shell';
import { AssistantPanel } from './assistant-panel';

export const metadata = { title: 'Administration' };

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

  // Navigation is derived from verified permissions — users only ever see
  // modules they are allowed to open.
  const allNav: (PortalNavItem & { permission: string })[] = [
    { href: '/admin', label: 'Dashboard', icon: 'dashboard', permission: '' },
    { href: '/admin/members', label: 'Members', icon: 'members', permission: 'members:read' },
    { href: '/admin/families', label: 'Families', icon: 'welfare', permission: 'families:read' },
    { href: '/admin/visitors', label: 'Visitors', icon: 'tickets', permission: 'visitors:read' },
    { href: '/admin/attendance', label: 'Attendance', icon: 'attendance', permission: 'attendance:read' },
    { href: '/admin/ministries', label: 'Ministries', icon: 'settings', permission: 'ministries:read' },
    { href: '/admin/groups', label: 'Small groups', icon: 'discipleship', permission: 'groups:read' },
    { href: '/admin/events', label: 'Events', icon: 'events', permission: 'events:read' },
    { href: '/admin/volunteers', label: 'Volunteers', icon: 'users', permission: 'volunteers:read' },
    { href: '/admin/children', label: 'Children', icon: 'children', permission: 'children:read' },
    { href: '/admin/sermons', label: 'Sermons', icon: 'media', permission: 'media:read' },
    { href: '/admin/discipleship', label: 'Discipleship', icon: 'discipleship', permission: 'discipleship:read' },
    { href: '/admin/worship', label: 'Worship', icon: 'worship', permission: 'worship:read' },
    { href: '/admin/comms', label: 'Communication', icon: 'prayer', permission: 'comms:read' },
    { href: '/admin/analytics', label: 'Analytics', icon: 'reports', permission: 'members:read' },
    { href: '/admin/reports', label: 'Reports & exports', icon: 'export', permission: 'members:read' },
    { href: '/admin/staff', label: 'Staff & privacy', icon: 'staff', permission: 'members:read' },
    { href: '/admin/members?status=inactive', label: 'Archived members', icon: 'archive', permission: 'members:read' },
    { href: '/admin/automations', label: 'Automations', icon: 'settings', permission: 'settings:read' },
    { href: '/admin/branches', label: 'Branches', icon: 'members', permission: 'members:read' },
    { href: '/admin/giving', label: 'Giving', icon: 'giving', permission: 'giving:read' },
    { href: '/admin/finance', label: 'Finance', icon: 'finance', permission: 'accounting:read' },
  ];
  const nav = allNav.filter((item) => !item.permission || permissions.includes(item.permission));

  return (
    <PortalShell
      variant="admin"
      portalTitle="Church administration"
      tenantName={session.membership?.tenant.name ?? null}
      userName={session.user.name}
      userEmail={session.user.email}
      nav={nav}
    >
      {children}
        <AssistantPanel />
    </PortalShell>
  );
}
