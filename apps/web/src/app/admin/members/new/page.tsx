import { redirect } from 'next/navigation';
import { PageHeader } from '@church-connect/ui';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { NewMemberForm } from '@/components/new-member-form';

export const metadata = { title: 'Add member' };

export default async function NewMemberPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/members/new');
  const api = await serverApi();

  // Branch options come from the dashboard services/branches the API exposes
  // through the public tenant info (branch names are not confidential).
  let branches: { id: string; name: string }[] = [];
  try {
    const info = await api.public.tenant(session.membership?.tenant.slug ?? '');
    branches = info.branches.map((b) => ({ id: b.id, name: b.name }));
  } catch {
    branches = [];
  }

  return (
    <div>
      <PageHeader title="Add member" description="Create a new person on the church register." />
      <NewMemberForm branches={branches} />
    </div>
  );
}
