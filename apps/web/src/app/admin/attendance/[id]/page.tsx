import { notFound, redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { AttendanceRecorder } from '@/components/attendance-recorder';

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/attendance');
  const { id } = await params;
  const api = await serverApi();

  let detail: Awaited<ReturnType<typeof api.attendance.sessionDetail>> | null = null;
  try {
    detail = await api.attendance.sessionDetail(id);
  } catch {
    detail = null;
  }
  if (!detail) notFound();

  return (
    <AttendanceRecorder
      sessionId={detail.id}
      serviceName={detail.serviceName}
      sessionDate={detail.sessionDate}
      roster={detail.roster}
      initialHeadcounts={detail.headcounts}
    />
  );
}
