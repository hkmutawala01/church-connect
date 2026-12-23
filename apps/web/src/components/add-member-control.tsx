'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, UserPlus, X } from 'lucide-react';
import { Button, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

interface FoundMember {
  id: string;
  firstName: string;
  lastName: string;
  membershipNumber: string;
}

/**
 * Search-and-add control used by ministries, groups, families and events —
 * finds people through the API (tenant-scoped) and links them to the target.
 */
export function AddMemberControl({
  target,
  targetId,
  label = 'Add person',
}: {
  target: 'ministry' | 'group' | 'event' | 'family';
  targetId: string;
  label?: string;
}) {
  const router = useRouter();
  const api = browserApi();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundMember[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  async function search() {
    if (query.trim().length < 2) return;
    const { items } = await api.ministries.searchMembers(query.trim());
    setResults(items);
    setOpen(true);
  }

  async function add(memberId: string) {
    setBusyId(memberId);
    try {
      if (target === 'ministry') await api.ministries.addMember(targetId, memberId);
      else if (target === 'group') await api.groups.addMember(targetId, memberId);
      else if (target === 'family')
        await api.families.addMember(targetId, { memberId, relationship: 'other', isPrimary: false });
      else await api.events.register(targetId, memberId);
      router.refresh();
      setResults(null);
      setQuery('');
      setOpen(false);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <Input
          placeholder="Search people…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              search();
            }
          }}
          className="w-56"
        />
        <Button size="sm" variant="outline" onClick={search}>
          <UserPlus size={14} /> {label}
        </Button>
      </div>
      {open && results ? (
        <div className="absolute right-0 top-full mt-2 w-80 bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius)] shadow-[var(--cc-shadow-lg)] z-10 max-h-72 overflow-y-auto">
          <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--cc-border)]">
            <span className="text-xs font-semibold text-[var(--cc-text-subtle)] uppercase tracking-wide">
              {results.length} match{results.length === 1 ? '' : 'es'}
            </span>
            <button onClick={() => setOpen(false)} className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)]">
              <X size={14} />
            </button>
          </div>
          {results.length === 0 ? (
            <p className="px-3 py-4 text-sm text-[var(--cc-text-muted)]">No matching people.</p>
          ) : (
            results.map((member) => (
              <button
                key={member.id}
                onClick={() => add(member.id)}
                disabled={busyId === member.id}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-[var(--cc-surface-muted)] transition disabled:opacity-50"
              >
                <span className="text-sm">
                  {member.firstName} {member.lastName}
                  <span className="block text-xs text-[var(--cc-text-subtle)]">{member.membershipNumber}</span>
                </span>
                {busyId === member.id ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} className="text-brand" />}
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
