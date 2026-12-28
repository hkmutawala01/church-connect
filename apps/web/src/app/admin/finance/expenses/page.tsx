import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, statusTone } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';
import { ExpenseDecision } from '@/components/expense-decision';

export const metadata = { title: 'Expenses' };

interface ExpenseRow {
  id: string;
  title: string;
  amount: string;
  category: string;
  status: string;
  submittedAt: string;
  decidedAt: string | null;
  requesterFirstName: string | null;
  requesterLastName: string | null;
}

export default async function ExpensesPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/finance/expenses');
  const api = await serverApi();

  const result = await api.accounting.expenses().catch(() => ({ items: [] }));
  const rows: ExpenseRow[] = result.items;

  return (
    <div>
      <PageHeader
        title="Expense requests"
        description="Approval workflow for church spending — approved by a different role than submission."
      />
      <Card>
        <CardHeader title={`${rows.length} requests`} />
        <DataTable<ExpenseRow>
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            { key: 'title', header: 'Request', render: (row) => <span className="font-medium">{row.title}</span> },
            {
              key: 'requester',
              header: 'By',
              render: (row) =>
                row.requesterFirstName ? `${row.requesterFirstName} ${row.requesterLastName ?? ''}` : '—',
            },
            { key: 'category', header: 'Category', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.category}</span> },
            { key: 'amount', header: 'Amount', render: (row) => <span className="font-semibold tabular-nums">{formatMoney(toMinorUnits(row.amount))}</span> },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status === 'approved' || row.status === 'paid' ? 'active' : row.status)}>{row.status}</Badge> },
            {
              key: 'actions',
              header: '',
              render: (row) =>
                row.status === 'submitted' || row.status === 'approved' ? (
                  <ExpenseDecision expenseId={row.id} status={row.status} />
                ) : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}
