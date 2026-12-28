'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, UserMinus } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/**
 * Remove a person from a family, ministry, group, or event registration.
 */
export function RemoveMemberButton({
  target,
  targetId,
  memberId,
  name,
}: {
  target: 'family' | 'ministry' | 'group' | 'event';
  targetId: string;
  memberId: string;
  name: string;
}) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!window.confirm(`Remove ${name} from this ${target}?`)) return;
    setBusy(true);
    try {
      if (target === 'family') await api.families.removeMember(targetId, memberId);
      else if (target === 'ministry') await api.ministries.removeMember(targetId, memberId);
      else if (target === 'group') await api.groups.removeMember(targetId, memberId);
      else await api.events.unregister(targetId, memberId);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={remove}
      title={`Remove ${name}`}
    >
      {busy ? <Loader2 size={13} className="animate-spin" /> : <UserMinus size={13} className="text-[var(--cc-danger)]" />}
    </Button>
  );
}
