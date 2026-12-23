import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, EmptyState, PageHeader } from '@church-connect/ui';
import { RuleForm } from './rule-form';

export const metadata = { title: 'Automations' };

const TRIGGER_LABELS: Record<string, string> = {
  visitor_followups_overdue: 'Visitor follow-ups overdue',
  giving_lapsed: 'Giving lapsed',
  pastoral_case_stale: 'Stale pastoral case',
};

const RECIPIENT_LABELS: Record<string, string> = {
  owner: 'Church owner',
  assigned: 'Assigned person',
  pastors: 'Pastors & owner',
};

/** Automations (R3): tenant-configurable daily notification rules. */
export default async function AutomationsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/automations');
  const api = await serverApi();
  const rules = await api.automations.listRules().catch(() => ({ items: [] }));

  return (
    <div>
      <PageHeader
        title="Automations"
        description="Daily rules your church configures: a data condition, who gets told, and what they see. Runs once a day, one notification per person per day."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] items-start">
        <Card>
          <CardHeader
            title={`Rules (${rules.items.length})`}
            description="Evaluated nightly by the job worker — in-app notification plus device push (title/body only)"
          />
          {rules.items.length === 0 ? (
            <EmptyState
              title="No rules yet"
              description="Create your first rule on the right — or run with the built-in default: overdue visitor follow-ups notify the church owner."
            />
          ) : (
            <ul className="divide-y divide-[var(--cc-border)]">
              {rules.items.map((rule) => (
                <li key={rule.id} className="px-5 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{rule.name}</p>
                      <p className="text-xs text-[var(--cc-text-muted)]">
                        {TRIGGER_LABELS[rule.trigger] ?? rule.trigger}
                        {rule.trigger === 'giving_lapsed' ? ` · ${rule.params.months ?? 6} months` : null}
                        {rule.trigger === 'pastoral_case_stale' ? ` · ${rule.params.days ?? 14} days` : null}
                        {' · '}{RECIPIENT_LABELS[rule.recipients] ?? rule.recipients}
                      </p>
                      <p className="text-sm text-[var(--cc-text-muted)] mt-1 line-clamp-2">{rule.body}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <Badge tone={rule.enabled ? 'success' : 'neutral'}>{rule.enabled ? 'on' : 'off'}</Badge>
                      <p className="text-xs text-[var(--cc-text-subtle)] mt-1">
                        {rule.notificationsCreated} sent
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <RuleForm />
      </div>
    </div>
  );
}
