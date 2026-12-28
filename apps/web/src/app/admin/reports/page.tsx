import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { PageHeader } from '@church-connect/ui';
import { ReportExporter } from './report-exporter';

export const metadata = { title: 'Reports & exports' };

export default async function ReportsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/reports');

  return (
    <div>
      <PageHeader
        title="Reports & CSV exports"
        description="Download live operational and financial registers filtered by your role permissions."
      />
      <ReportExporter permissions={session.permissions ?? []} />
    </div>
  );
}
