import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Mail, Phone, Plus, Search, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Avatar, Badge, Button, buttonClasses, Card, CardHeader, DataTable, Input, Pagination, PageHeader, StatCard, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Members' };

type ServerApiClient = Awaited<ReturnType<typeof serverApi>>;
type MembersResult = Awaited<ReturnType<ServerApiClient['members']['list']>>;

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/members');
  const api = await serverApi();
  const params = await searchParams;
  const page = Number(params.page ?? '1') || 1;

  let result: MembersResult | null = null;
  try {
    result = await api.members.list({ q: params.q, status: params.status, page, pageSize: 20 });
  } catch {
    result = null;
  }

  const statusFilters = [
    { value: '', label: 'All' },
    { value: 'member', label: 'Members' },
    { value: 'regular_attender', label: 'Regulars' },
    { value: 'visitor', label: 'Visitors' },
    { value: 'inactive', label: 'Inactive' },
  ];

  return (
    <div>
      <PageHeader
        title="Members"
        description={`${result?.total ?? 0} people on the register.`}
        actions={
          <a href="/admin/members/new" className={buttonClasses('primary')}>
            <Plus size={16} /> Add member
          </a>
        }
      />

      {result ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-6">
          <StatCard label="Total in register" value={result.total} icon={<Users size={20} />} tone="info" variant="solid" />
          <StatCard label="On this page" value={result.items.length} icon={<Users size={20} />} tone="brand" />
          <StatCard label="With phone" value={result.items.filter((m) => Boolean(m.phone)).length} icon={<Phone size={20} />} tone="success" />
          <StatCard label="With email" value={result.items.filter((m) => Boolean(m.email)).length} icon={<Mail size={20} />} tone="purple" />
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="Register"
          description="Search by name, number, phone or email"
          action={
            <form className="flex items-center gap-2" action="/admin/members">
              {params.status ? <input type="hidden" name="status" value={params.status} /> : null}
              <Input name="q" defaultValue={params.q ?? ''} placeholder="Search people…" className="w-56" />
              <Button type="submit" size="sm" variant="outline">
                <Search size={14} />
              </Button>
            </form>
          }
        />
        <div className="px-5 pt-3 flex flex-wrap gap-1.5">
          {statusFilters.map((filter) => {
            const active = (params.status ?? '') === filter.value;
            const query = new URLSearchParams();
            if (params.q) query.set('q', params.q);
            if (filter.value) query.set('status', filter.value);
            const href = `/admin/members${query.toString() ? `?${query}` : ''}`;
            return (
              <Link
                key={filter.label}
                href={href}
                className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                  active ? 'bg-brand text-white' : 'bg-[var(--cc-surface-muted)] text-[var(--cc-text-muted)] hover:bg-brand/10'
                }`}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>

        {result ? (
          <>
            <DataTable
              rows={result.items}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: 'name',
                  header: 'Name',
                  render: (row) => (
                    <Link href={`/admin/members/${row.id}`} className="flex items-center gap-3 font-medium text-brand hover:underline">
                      <Avatar name={`${row.firstName} ${row.lastName}`} size={34} src={row.photoUrl} />
                      <span>{row.firstName} {row.lastName}</span>
                    </Link>
                  ),
                },
                { key: 'number', header: 'Number', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.membershipNumber}</span> },
                { key: 'branch', header: 'Branch', render: (row) => row.branchName ?? '—' },
                { key: 'contact', header: 'Phone', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.phone ?? '—'}</span> },
                { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status.replace('_', ' ')}</Badge> },
                { key: 'joined', header: 'Joined', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.joinedAt ?? '—'}</span> },
              ]}
            />
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath="/admin/members" />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-[var(--cc-text-muted)]">The member register is unavailable right now.</p>
        )}
      </Card>
    </div>
  );
}
