'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Download, KeyRound, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, CardHeader, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';
import type { MfaEnrollment, MfaStatus } from '@church-connect/types';

type Phase =
  | { step: 'loading' }
  | { step: 'off' }
  | { step: 'enrolling'; enrollment: MfaEnrollment; qr: string | null }
  | { step: 'backup'; codes: string[] }
  | { step: 'on'; status: MfaStatus };

export function MfaWizard() {
  // Stable instance: a new one per render would recreate the refresh
  // callback and re-fire the status effect, resetting the wizard mid-flight.
  const api = useMemo(() => browserApi(), []);
  const [phase, setPhase] = useState<Phase>({ step: 'loading' });
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const status = await api.auth.mfaStatus();
      setPhase(
        status.pending
          ? { step: 'off' } // stale pending secret: restart enrollment cleanly
          : status.enabled
            ? { step: 'on', status }
            : { step: 'off' },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load security status.');
      setPhase({ step: 'off' });
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function startEnrollment() {
    setError(null);
    setBusy(true);
    try {
      const enrollment = await api.auth.mfaEnroll();
      // QR rendered client-side from the otpauth:// URI (standard format —
      // any authenticator app can also add the key manually).
      let qr: string | null = null;
      try {
        const QRCode = (await import('qrcode')).default;
        qr = await QRCode.toDataURL(enrollment.provisioningUri, {
          width: 220,
          margin: 1,
          color: { dark: '#14213d', light: '#ffffff' },
        });
      } catch {
        qr = null; // manual key entry still works
      }
      setPhase({ step: 'enrolling', enrollment, qr });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start setup.');
    } finally {
      setBusy(false);
    }
  }

  async function activate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { backupCodes } = await api.auth.mfaActivate({ code });
      setCode('');
      setPhase({ step: 'backup', codes: backupCodes });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not match.');
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { backupCodes } = await api.auth.mfaRegenerateBackupCodes({ password });
      setPassword('');
      setPhase({ step: 'backup', codes: backupCodes });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wrong password.');
    } finally {
      setBusy(false);
    }
  }

  async function disable(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.auth.mfaDisable({ password, code: disableCode });
      setPassword('');
      setDisableCode('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not turn off two-factor.');
    } finally {
      setBusy(false);
    }
  }

  function copyCodes() {
    if (phase.step !== 'backup') return;
    void navigator.clipboard.writeText(phase.codes.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  function downloadCodes() {
    if (phase.step !== 'backup') return;
    const blob = new Blob([phase.codes.join('\n') + '\n'], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'church-connect-backup-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  if (phase.step === 'loading') {
    return (
      <Card className="p-8 flex items-center justify-center text-[var(--cc-text-muted)]">
        <Loader2 size={20} className="animate-spin" />
      </Card>
    );
  }

  return (
    <>
      {phase.step === 'off' ? (
        <Card>
          <CardHeader
            title="Two-factor authentication"
            description="Add a second factor to your sign-in: a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password)."
          />
          <div className="px-5 pb-5 flex items-center gap-3 pt-2">
            <ShieldAlert size={20} className="text-[var(--cc-warning)]" />
            <p className="text-sm text-[var(--cc-text-muted)] flex-1">
              Currently <strong>off</strong> — your password alone protects this account.
            </p>
          </div>
          <div className="px-5 pb-5">
            <Button onClick={startEnrollment} disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
              Start two-factor setup
            </Button>
          </div>
          {error ? <p className="px-5 pb-5 text-sm text-[var(--cc-danger)]">{error}</p> : null}
        </Card>
      ) : null}

      {phase.step === 'enrolling' ? (
        <Card>
          <CardHeader
            title="Scan the QR code"
            description="Open your authenticator app, choose “Add account”, and scan this code."
          />
          <div className="px-5 pb-5">
            <div className="flex flex-col sm:flex-row gap-6 items-start">
              {phase.qr ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={phase.qr}
                  alt="Two-factor QR code"
                  width={220}
                  height={220}
                  className="rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-white"
                />
              ) : (
                <div className="w-[220px] h-[220px] rounded-[var(--cc-radius)] border border-dashed border-[var(--cc-border)] flex items-center justify-center text-xs text-[var(--cc-text-subtle)] text-center px-4">
                  QR unavailable — use the manual key
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--cc-text-subtle)]">
                  Manual entry key
                </p>
                <p className="mt-1 font-mono text-sm tracking-wider break-all select-all bg-[var(--cc-surface-muted)] rounded-[var(--cc-radius-sm)] px-3 py-2">
                  {phase.enrollment.secret}
                </p>
                <p className="mt-3 text-sm text-[var(--cc-text-muted)]">
                  Then enter the 6-digit code the app shows to confirm the setup:
                </p>
                <form onSubmit={activate} className="mt-3 flex gap-2 items-start">
                  <FormField label="Verification code" htmlFor="activate-code">
                    <Input
                      id="activate-code"
                      inputMode="text"
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="123456"
                      className="font-mono tracking-widest w-40"
                    />
                  </FormField>
                  <Button type="submit" disabled={busy} className="mt-6">
                    {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                    Confirm
                  </Button>
                </form>
              </div>
            </div>
          </div>
          {error ? <p className="px-5 pb-5 text-sm text-[var(--cc-danger)]">{error}</p> : null}
        </Card>
      ) : null}

      {phase.step === 'backup' ? (
        <Card>
          <CardHeader
            title="Save your backup codes"
            description="Each code signs you in ONCE if you lose your phone. They will not be shown again."
          />
          <div className="px-5 pb-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {phase.codes.map((backupCode) => (
                <p
                  key={backupCode}
                  className="font-mono text-sm tracking-widest text-center bg-[var(--cc-surface-muted)] rounded-[var(--cc-radius-sm)] px-2 py-2"
                >
                  {backupCode}
                </p>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="outline" size="sm" onClick={copyCodes}>
                <Copy size={14} />
                {copied ? 'Copied!' : 'Copy codes'}
              </Button>
              <Button variant="outline" size="sm" onClick={downloadCodes}>
                <Download size={14} />
                Download .txt
              </Button>
              <Button size="sm" onClick={() => void refresh()}>
                <CheckCircle2 size={14} />
                I saved them
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {phase.step === 'on' ? (
        <>
          <Card>
            <CardHeader
              title="Two-factor authentication"
              description="A 6-digit code from your authenticator app is required at sign-in."
            />
            <div className="px-5 pb-5 flex items-center gap-3 pt-2">
              <ShieldCheck size={20} className="text-[var(--cc-success)]" />
              <p className="text-sm text-[var(--cc-text-muted)] flex-1">
                Currently <strong>on</strong> · {phase.status.backupCodesRemaining} unused backup{' '}
                {phase.status.backupCodesRemaining === 1 ? 'code' : 'codes'}
              </p>
              <Badge tone="success">Enabled</Badge>
            </div>
          </Card>

          <Card className="mt-6">
            <CardHeader
              title="New backup codes"
              description="Generate a fresh set — the previous codes stop working immediately."
            />
            <form onSubmit={regenerate} className="px-5 pb-5 flex gap-2 items-start">
              <FormField label="Confirm password" htmlFor="regen-password">
                <Input
                  id="regen-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </FormField>
              <Button type="submit" variant="outline" disabled={busy} className="mt-6">
                {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                Regenerate
              </Button>
            </form>
          </Card>

          <Card className="mt-6">
            <CardHeader
              title="Turn off two-factor"
              description="Requires your password and a current code — the two root credentials of the account."
            />
            <form onSubmit={disable} className="px-5 pb-5 flex flex-wrap gap-2 items-start">
              <FormField label="Password" htmlFor="disable-password">
                <Input
                  id="disable-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </FormField>
              <FormField label="Current code" htmlFor="disable-code">
                <Input
                  id="disable-code"
                  inputMode="text"
                  required
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value.toUpperCase())}
                  placeholder="123456"
                  className="font-mono tracking-widest w-40"
                />
              </FormField>
              <Button type="submit" variant="danger" disabled={busy} className="mt-6">
                {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                Turn off
              </Button>
            </form>
            {error ? <p className="px-5 pb-5 text-sm text-[var(--cc-danger)]">{error}</p> : null}
          </Card>
        </>
      ) : null}
    </>
  );
}
