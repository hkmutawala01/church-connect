'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Mark a prayer request as answered. */
export function MarkAnswered({ prayerId }: { prayerId: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function mark() {
    setBusy(true);
    try {
      await api.prayer.update(prayerId, { status: 'answered' });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="sm" variant="outline" onClick={mark} disabled={busy} title="Mark answered">
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} className="text-[var(--cc-success)]" />}
    </Button>
  );
}
