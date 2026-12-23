'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input, Select, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

const TRIGGERS = [
  { value: 'visitor_followups_overdue', label: 'Visitor follow-ups overdue' },
  { value: 'giving_lapsed', label: 'Giving lapsed (months)' },
  { value: 'pastoral_case_stale', label: 'Pastoral case stale (days)' },
];

export function RuleForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('visitor_followups_overdue');
  const [months, setMonths] = useState('6');
  const [days, setDays] = useState('14');
  const [recipients, setRecipients] = useState('owner');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await browserApi().automations.createRule({
        name: name.trim(),
        trigger,
        params: trigger === 'giving_lapsed' ? { months: Number(months) } : trigger === 'pastoral_case_stale' ? { days: Number(days) } : {},
        recipients,
        title: title.trim(),
        body: body.trim(),
      });
      setName('');
      setTitle('');
      setBody('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the rule.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="New rule" description="Runs daily at night — one notification per person per day" />
      <form onSubmit={submit} className="px-5 pb-5 space-y-3">
        <FormField label="Name" htmlFor="rule-name">
          <Input id="rule-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Overdue follow-up watch" />
        </FormField>
        <FormField label="Trigger" htmlFor="rule-trigger">
          <Select id="rule-trigger" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
            {TRIGGERS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </Select>
        </FormField>
        {trigger === 'giving_lapsed' ? (
          <FormField label="Lapsed after (months)" htmlFor="rule-months">
            <Input id="rule-months" type="number" min={1} max={60} value={months} onChange={(e) => setMonths(e.target.value)} />
          </FormField>
        ) : null}
        {trigger === 'pastoral_case_stale' ? (
          <FormField label="Stale after (days)" htmlFor="rule-days">
            <Input id="rule-days" type="number" min={1} max={180} value={days} onChange={(e) => setDays(e.target.value)} />
          </FormField>
        ) : null}
        <FormField label="Notify" htmlFor="rule-recipients">
          <Select id="rule-recipients" value={recipients} onChange={(e) => setRecipients(e.target.value)}>
            <option value="owner">Church owner</option>
            <option value="assigned">Assigned person</option>
            <option value="pastors">Pastors &amp; owner</option>
          </Select>
        </FormField>
        <FormField label="Notification title" htmlFor="rule-title">
          <Input id="rule-title" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Follow-ups need attention" />
        </FormField>
        <FormField label="Message body ({count} inserts the number)" htmlFor="rule-body">
          <Textarea id="rule-body" required rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="{count} visitor follow-up(s) are overdue. Open Visitors to catch up." />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <Button type="submit" block disabled={busy || !name || !title || !body}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
          Create rule
        </Button>
      </form>
    </Card>
  );
}
