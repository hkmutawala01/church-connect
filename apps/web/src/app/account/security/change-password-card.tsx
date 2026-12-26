'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

const MIN_PASSWORD_LENGTH = 10;

export function ChangePasswordCard() {
  const api = useMemo(() => browserApi(), []);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Choose a new password that differs from your current password.');
      return;
    }

    setBusy(true);
    try {
      await api.auth.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader
        title="Password"
        description="Change your password. All other active sessions will be signed out immediately."
      />
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Current password">
          <Input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </FormField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label={`New password (min ${MIN_PASSWORD_LENGTH} characters)`}>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Confirm new password">
            <Input
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </FormField>
        </div>

        {error && (
          <p role="alert" className="text-sm text-[var(--cc-danger)]">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="flex items-center gap-2 text-sm text-[var(--cc-success)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Password updated. Other sessions have been signed out.
          </p>
        )}

        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <KeyRound className="h-4 w-4 mr-2" />}
          Update password
        </Button>
      </form>
    </Card>
  );
}
