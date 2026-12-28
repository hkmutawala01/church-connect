import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { PageHeader } from '@church-connect/ui';
import { StaffManager } from './staff-manager';

export const metadata = { title: 'Staff & privacy' };

export default async function StaffPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/staff');

  const permissions = session.permissions ?? [];
  const canManageStaff = permissions.includes('staff:manage');
  const canManageSettings = permissions.includes('settings:write');
  const api = await serverApi();

  const [staffRes, rolesRes, invitesRes, dsarRes] = await Promise.all([
    api.staff.list().catch(() => ({ items: [] })),
    api.staff.roles().catch(() => ({ items: [] })),
    api.staff.invites().catch(() => ({ items: [] })),
    canManageSettings ? api.staff.dataRequests().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
  ]);

  return (
    <div>
      <PageHeader
        title="Staff, roles & privacy"
        description="Invite team members, manage role assignments, check MFA status, and process member data requests."
      />
      <StaffManager
        staff={staffRes.items}
        roles={rolesRes.items}
        invites={invitesRes.items}
        dataRequests={dsarRes.items}
        canManageStaff={canManageStaff}
        canManageSettings={canManageSettings}
      />
    </div>
  );
}
