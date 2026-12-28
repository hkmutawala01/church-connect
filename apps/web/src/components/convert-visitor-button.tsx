'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, UserCheck } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Convert a visitor record to a full member (preserves history and timeline). */
export function ConvertVisitorButton({ visitorId, name }: { visitorId: string; name: string }) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [busy, setBusy] = useState(false);

  async function convert() {
    if (!window.confirm(`Convert ${name} from visitor to full member?`)) return;
    setBusy(true);
    try {
      await api.visitors.convert(visitorId);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={convert} title="Convert to member">
      {busy ? <Loader2 size={13} className="animate-spin" /> : <UserCheck size={13} className="text-[var(--cc-success)]" />}
      Convert
    </Button>
  );
}
