import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { PageHeader } from '@church-connect/ui';
import { StartSessionForm } from '@/components/start-session-form';

export const metadata = { title: 'Take attendance' };

export default async function RecordAttendancePage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/attendance/record');
  const api = await serverApi();

  const services = await api.attendance.services().catch(() => ({ items: [] }));

  return (
    <div>
      <PageHeader title="Take attendance" description="Start or resume a service session." />
      <StartSessionForm services={services.items.map((s) => ({ id: s.id, name: s.name }))} />
    </div>
  );
}
