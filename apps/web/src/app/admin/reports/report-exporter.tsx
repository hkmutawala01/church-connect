'use client';

import { useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button, Card, CardHeader } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

function csvEscape(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  const lines = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface ReportDef {
  id: string;
  title: string;
  description: string;
  permission: string;
}

const REPORTS: ReportDef[] = [
  { id: 'members', title: 'Active members directory', description: 'Names, contacts, membership numbers, branch and status.', permission: 'members:read' },
  { id: 'archived', title: 'Archived / inactive members', description: 'Soft-archived members retained for audit and giving history.', permission: 'members:read' },
  { id: 'donations', title: 'Donation register', description: 'Recent recorded donations with fund, channel, status and receipt number.', permission: 'giving:read' },
  { id: 'expenses', title: 'Expense requests', description: 'Submitted, approved, rejected and paid expense requests.', permission: 'expenses:read' },
  { id: 'attendance', title: 'Attendance sessions', description: 'Recent service attendance totals and headcounts.', permission: 'attendance:read' },
];

export function ReportExporter({ permissions }: { permissions: string[] }) {
  const api = useMemo(() => browserApi(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(id: string) {
    setBusy(id);
    setError(null);
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      if (id === 'members' || id === 'archived') {
        const res = await api.members.list({ page: 1, pageSize: 1000, status: id === 'archived' ? 'inactive' : undefined });
        downloadCsv(
          `${id}-${stamp}.csv`,
          ['Membership #', 'First name', 'Last name', 'Status', 'Phone', 'Email', 'Branch', 'Joined'],
          res.items.map((m) => [m.membershipNumber, m.firstName, m.lastName, m.status, m.phone, m.email, m.branchName, m.joinedAt]),
        );
      } else if (id === 'donations') {
        const res = await api.giving.donations({ page: 1, pageSize: 1000 });
        downloadCsv(
          `donations-${stamp}.csv`,
          ['Date', 'Donor', 'Fund', 'Channel', 'Status', 'Receipt #', 'Amount', 'Currency'],
          res.items.map((d) => [
            d.donationDate,
            d.donorFirstName ? `${d.donorFirstName} ${d.donorLastName ?? ''}`.trim() : 'Anonymous',
            d.fundName,
            d.channel,
            d.status,
            d.receiptNumber,
            d.amount,
            d.currency,
          ]),
        );
      } else if (id === 'expenses') {
        const res = await api.accounting.expenses();
        downloadCsv(
          `expenses-${stamp}.csv`,
          ['Title', 'Category', 'Amount', 'Status', 'Submitted', 'Decided'],
          res.items.map((e) => [e.title, e.category, e.amount, e.status, e.submittedAt, e.decidedAt]),
        );
      } else if (id === 'attendance') {
        const res = await api.attendance.sessions();
        downloadCsv(
          `attendance-${stamp}.csv`,
          ['Date', 'Service', 'Status', 'Named members', 'Headcount total'],
          res.items.map((s) => [s.sessionDate, s.serviceName, s.status, s.recordedCount, s.headcountTotal]),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  }

  const visible = REPORTS.filter((r) => permissions.includes(r.permission));

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="text-sm text-[var(--cc-danger)] bg-[var(--cc-danger-bg)] px-4 py-3 rounded-[var(--cc-radius)]">
          {error}
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((report) => (
          <Card key={report.id}>
            <CardHeader
              title={report.title}
              description={report.description}
              action={
                <Button size="sm" variant="outline" disabled={busy === report.id} onClick={() => run(report.id)}>
                  {busy === report.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  CSV
                </Button>
              }
            />
          </Card>
        ))}
      </div>
    </div>
  );
}
