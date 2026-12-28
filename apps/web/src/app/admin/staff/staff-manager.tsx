'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, CheckCircle2, Download, Loader2, ShieldAlert, Trash2, UserPlus } from 'lucide-react';
import { Badge, Button, Card, CardHeader, FormField, Input, statusTone } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

interface StaffItem {
  userId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  status: string;
  membershipStatus: string;
  isOwner: boolean;
  mfaEnabled: boolean;
  roleKey: string | null;
  roleName: string | null;
  joinedAt: string;
}

interface RoleItem {
  id: string;
  key: string;
  name: string;
  description: string | null;
}

interface InviteItem {
  id: string;
  email: string;
  roleKey: string | null;
  roleName: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

interface DataRequestItem {
  id: string;
  userId: string;
  requestType: string;
  status: string;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export function StaffManager({
  staff,
  roles,
  invites,
  dataRequests,
  canManageStaff,
  canManageSettings,
}: {
  staff: StaffItem[];
  roles: RoleItem[];
  invites: InviteItem[];
  dataRequests: DataRequestItem[];
  canManageStaff: boolean;
  canManageSettings: boolean;
}) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState(roles.find((r) => r.key !== 'church_owner')?.key ?? '');

  async function sendInvite(event: React.FormEvent) {
    event.preventDefault();
    if (!inviteEmail || !inviteRole) return;
    setBusyId('invite');
    setError(null);
    setMessage(null);
    try {
      const res = await api.staff.createInvite({ email: inviteEmail.trim().toLowerCase(), roleKey: inviteRole });
      setInviteEmail('');
      setMessage(
        res.token
          ? `Invitation created for ${res.email}. (Dev token: ${res.token})`
          : `Invitation sent to ${res.email}.`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send invitation.');
    } finally {
      setBusyId(null);
    }
  }

  async function revokeInvite(id: string) {
    if (!window.confirm('Revoke this pending invitation?')) return;
    setBusyId(id);
    setError(null);
    try {
      await api.staff.revokeInvite(id);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke invitation.');
    } finally {
      setBusyId(null);
    }
  }

  async function changeRole(userId: string, roleKey: string) {
    setBusyId(`role-${userId}`);
    setError(null);
    try {
      await api.staff.changeRole(userId, { roleKey });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change role.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleStatus(userId: string, next: 'active' | 'suspended') {
    setBusyId(`status-${userId}`);
    setError(null);
    try {
      await api.staff.setStatus(userId, next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusyId(null);
    }
  }

  async function deactivate(userId: string, email: string) {
    if (!window.confirm(`Remove ${email} from this church and revoke their active sessions?`)) return;
    setBusyId(`del-${userId}`);
    setError(null);
    try {
      await api.staff.deactivate(userId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not deactivate account.');
    } finally {
      setBusyId(null);
    }
  }

  async function exportRequest(id: string) {
    setBusyId(`dsar-${id}`);
    setError(null);
    try {
      const payload = await api.staff.exportDataRequest(id);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `data-export-${id.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export request.');
    } finally {
      setBusyId(null);
    }
  }

  async function eraseRequest(id: string) {
    if (!window.confirm('Anonymize this user’s personal data and revoke access? Financial totals will be preserved.')) return;
    setBusyId(`dsar-${id}`);
    setError(null);
    try {
      await api.staff.eraseDataRequest(id);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not erase request.');
    } finally {
      setBusyId(null);
    }
  }

  async function rejectRequest(id: string) {
    const note = window.prompt('Reason for rejecting this request (optional):') ?? undefined;
    setBusyId(`dsar-${id}`);
    setError(null);
    try {
      await api.staff.resolveDataRequest(id, { status: 'rejected', note });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update request.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="text-sm text-[var(--cc-danger)] bg-[var(--cc-danger-bg)] px-4 py-3 rounded-[var(--cc-radius)]">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="text-sm text-[var(--cc-success)] bg-[var(--cc-success-bg)] px-4 py-3 rounded-[var(--cc-radius)] break-all">
          {message}
        </p>
      ) : null}

      {canManageStaff ? (
        <Card>
          <CardHeader title="Invite staff member" description="Send a single-use invitation link (expires in 7 days)." />
          <form onSubmit={sendInvite} className="px-5 pb-5 grid gap-3 sm:grid-cols-[1fr_220px_auto] items-end">
            <FormField label="Email address" htmlFor="invite-email">
              <Input
                id="invite-email"
                type="email"
                required
                placeholder="treasurer@church.org"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </FormField>
            <FormField label="Role" htmlFor="invite-role">
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="w-full text-sm rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2"
              >
                {roles.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <Button type="submit" disabled={busyId === 'invite' || !inviteRole}>
              {busyId === 'invite' ? <Loader2 size={15} className="animate-spin" /> : <UserPlus size={15} />}
              Invite
            </Button>
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={`Team (${staff.length})`} description="Active and suspended church staff accounts" />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-[var(--cc-text-subtle)] border-b border-[var(--cc-border)]">
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="px-5 py-3 font-medium">Role</th>
                <th className="px-5 py-3 font-medium">MFA</th>
                <th className="px-5 py-3 font-medium">Status</th>
                {canManageStaff ? <th className="px-5 py-3 font-medium text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {staff.map((person) => {
                const name = [person.firstName, person.lastName].filter(Boolean).join(' ') || person.email;
                return (
                  <tr key={person.userId} className="border-b border-[var(--cc-border)] last:border-0">
                    <td className="px-5 py-3">
                      <p className="font-medium text-[var(--cc-text)]">{name}</p>
                      <p className="text-xs text-[var(--cc-text-muted)]">{person.email}</p>
                    </td>
                    <td className="px-5 py-3">
                      {canManageStaff && !person.isOwner ? (
                        <select
                          aria-label={`Role for ${person.email}`}
                          defaultValue={person.roleKey ?? ''}
                          disabled={busyId === `role-${person.userId}`}
                          onChange={(e) => changeRole(person.userId, e.target.value)}
                          className="text-xs rounded-[var(--cc-radius-sm)] border border-[var(--cc-border)] bg-[var(--cc-surface)] px-2 py-1"
                        >
                          {roles.map((r) => (
                            <option key={r.key} value={r.key}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Badge tone={person.isOwner ? 'brand' : 'neutral'}>{person.roleName ?? 'Member'}</Badge>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {person.mfaEnabled ? (
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--cc-success)]">
                          <CheckCircle2 size={13} /> On
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--cc-warning)]">
                          <ShieldAlert size={13} /> Off
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={statusTone(person.membershipStatus === 'active' ? 'active' : 'suspended')}>
                        {person.membershipStatus}
                      </Badge>
                    </td>
                    {canManageStaff ? (
                      <td className="px-5 py-3 text-right">
                        {!person.isOwner ? (
                          <div className="inline-flex items-center gap-1.5">
                            {person.membershipStatus === 'active' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyId === `status-${person.userId}`}
                                onClick={() => toggleStatus(person.userId, 'suspended')}
                                title="Suspend"
                              >
                                <Ban size={13} />
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyId === `status-${person.userId}`}
                                onClick={() => toggleStatus(person.userId, 'active')}
                                title="Reactivate"
                              >
                                <CheckCircle2 size={13} className="text-[var(--cc-success)]" />
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === `del-${person.userId}`}
                              onClick={() => deactivate(person.userId, person.email)}
                              title="Remove from church"
                            >
                              <Trash2 size={13} className="text-[var(--cc-danger)]" />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--cc-text-subtle)]">Owner</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {invites.length > 0 ? (
        <Card>
          <CardHeader title="Pending invitations" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {invites.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between px-5 py-3 text-sm gap-4">
                <div>
                  <p className="font-medium">{inv.email}</p>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {inv.roleName ?? inv.roleKey} · expires {new Date(inv.expiresAt).toLocaleDateString()}
                  </p>
                </div>
                {canManageStaff && !inv.acceptedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === inv.id}
                    onClick={() => revokeInvite(inv.id)}
                  >
                    Revoke
                  </Button>
                ) : (
                  <Badge tone="neutral">{inv.acceptedAt ? 'Accepted' : 'Pending'}</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {canManageSettings ? (
        <Card>
          <CardHeader
            title={`Privacy & data requests (${dataRequests.length})`}
            description="Process member export, correction, and account deletion requests (Kenya DPA)."
          />
          {dataRequests.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-[var(--cc-text-muted)]">No data-subject requests submitted.</p>
          ) : (
            <ul className="divide-y divide-[var(--cc-border)]">
              {dataRequests.map((req) => (
                <li key={req.id} className="flex flex-wrap items-center justify-between px-5 py-3 text-sm gap-3">
                  <div>
                    <p className="font-medium capitalize">{req.requestType.replace('_', ' ')}</p>
                    <p className="text-xs text-[var(--cc-text-muted)]">
                      {new Date(req.createdAt).toLocaleDateString()} {req.note ? `· ${req.note}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone(req.status === 'completed' ? 'active' : req.status)}>{req.status}</Badge>
                    {req.status === 'pending' || req.status === 'in_progress' ? (
                      <>
                        {req.requestType === 'data_export' ? (
                          <Button size="sm" variant="outline" disabled={busyId === `dsar-${req.id}`} onClick={() => exportRequest(req.id)}>
                            <Download size={13} /> Export JSON
                          </Button>
                        ) : null}
                        {req.requestType === 'account_deletion' ? (
                          <Button size="sm" variant="outline" disabled={busyId === `dsar-${req.id}`} onClick={() => eraseRequest(req.id)}>
                            Erase
                          </Button>
                        ) : null}
                        <Button size="sm" variant="outline" disabled={busyId === `dsar-${req.id}`} onClick={() => rejectRequest(req.id)}>
                          Reject
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </div>
  );
}
