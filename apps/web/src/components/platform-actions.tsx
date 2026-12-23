'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Suspend / reactivate a church (audit-logged server-side). */
export function StatusButton({ tenantId, status }: { tenantId: string; status: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await api.platform.setTenantStatus(tenantId, status === 'active' ? 'suspended' : 'active');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Button variant={status === 'active' ? 'outline' : 'primary'} onClick={toggle} disabled={busy}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : null}
        {status === 'active' ? 'Suspend church' : 'Reactivate church'}
      </Button>
      {error ? <p className="mt-1 text-xs text-[var(--cc-danger)]">{error}</p> : null}
    </div>
  );
}

/** Change the church's subscription plan. */
export function PlanSelect({ tenantId, currentCode, plans }: { tenantId: string; currentCode: string | null; plans: { code: string; name: string }[] }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(currentCode ?? '');

  async function change() {
    if (!code || code === currentCode) return;
    setBusy(true);
    try {
      await api.platform.changePlan(tenantId, code);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Plan"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="h-9 rounded-md border border-[var(--cc-border)] bg-transparent px-2 text-sm"
      >
        {plans.map((p) => (
          <option key={p.code} value={p.code}>
            {p.name}
          </option>
        ))}
      </select>
      <Button size="sm" onClick={change} disabled={busy || !code || code === currentCode}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : null} Change plan
      </Button>
    </div>
  );
}

/** Downloadable JSON export of the church's data (audit-logged). */
export function ExportButton({ tenantId }: { tenantId: string }) {
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function exportData() {
    setBusy(true);
    try {
      const data = await api.platform.exportTenant(tenantId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tenant-export-${tenantId.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" onClick={exportData} disabled={busy}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : null} Export data (JSON)
    </Button>
  );
}

/**
 * Irreversible offboarding. Requires typing the church slug exactly —
 * the server double-checks it before deleting anything.
 */
export function OffboardButton({ tenantId, slug }: { tenantId: string; slug: string }) {
  const router = useRouter();
  const api = browserApi();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function offboard() {
    setBusy(true);
    setError(null);
    try {
      await api.platform.offboardTenant(tenantId, confirm);
      router.push('/platform/tenants');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Offboarding failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button variant="ghost" className="text-[var(--cc-danger)]" onClick={() => setOpen(true)}>
        Offboard church…
      </Button>
    );
  }

  return (
    <div className="rounded-md border border-[var(--cc-danger)] p-4 space-y-3">
      <p className="text-sm">
        This <strong>permanently deletes</strong> {slug} and all of its data (members, finances, media —
        everything). Type the slug <code className="font-mono bg-[var(--cc-muted)] px-1">{slug}</code> to confirm.
      </p>
      <div className="flex gap-2">
        <input
          aria-label="Confirm slug"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={slug}
          className="h-9 flex-1 rounded-md border border-[var(--cc-border)] bg-transparent px-3 text-sm font-mono"
        />
        <Button variant="primary" className="bg-[var(--cc-danger)]" onClick={offboard} disabled={busy || confirm !== slug}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null} Delete forever
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {error ? <p className="text-xs text-[var(--cc-danger)]">{error}</p> : null}
    </div>
  );
}
