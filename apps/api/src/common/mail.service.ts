/**
 * N4 (re-audit): email delivery. An SMTP adapter (nodemailer) driven by
 * SMTP_URL, with an injectable transport override for tests.
 *
 * Behaviour:
 *   - SMTP_URL set            → real delivery (verification, password reset,
 *                               staff invitations actually reach people);
 *   - override injected       → tests capture every message;
 *   - neither, dev/test       → the message is LOGGED (recipient and subject
 *                               only — token links are never written to
 *                               logs, audit round 4 N9) and the flow
 *                               continues (dev/demo already surfaces tokens
 *                               in responses);
 *   - neither, production      → REFUSE: a self-registered user who can
 *                               never verify, or a reset link nobody
 *                               receives, is worse than a loud failure.
 */
import { Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';

export const MAIL_TRANSPORT_OVERRIDE = Symbol('MAIL_TRANSPORT_OVERRIDE');

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  send(message: MailMessage): Promise<void>;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  private readonly transporter: Transporter | null = null;

  constructor(
    @Optional()
    @Inject(MAIL_TRANSPORT_OVERRIDE)
    private readonly override?: MailTransport | null,
  ) {
    if (process.env.SMTP_URL) {
      // Fail loudly rather than queue silently — callers surface 5xx so
      // operators see delivery problems immediately (10s connect/greet).
      this.transporter = nodemailer.createTransport(process.env.SMTP_URL);
    }
  }

  get configured(): boolean {
    return Boolean(this.override ?? this.transporter);
  }

  /** Call BEFORE any write: in production the flow must not start when it
   * cannot possibly deliver its email (verification, reset, invitations). */
  assertConfiguredForProduction(): void {
    if (process.env.NODE_ENV === 'production' && !this.configured) {
      throw new ServiceUnavailableException(
        'Email delivery is not configured — set SMTP_URL (and MAIL_FROM) so verification, ' +
          'password reset and invitation emails can be sent.',
      );
    }
  }

  async send(message: MailMessage): Promise<void> {
    if (this.override) {
      await this.override.send(message);
      return;
    }
    if (this.transporter) {
      await this.transporter.sendMail({
        from: process.env.MAIL_FROM ?? 'Church Connect <no-reply@churchconnect.example>',
        ...message,
      });
      return;
    }
    if (process.env.NODE_ENV === 'production') {
      // Defensive: assertConfiguredForProduction() should have caught this
      // before any side effects.
      throw new ServiceUnavailableException('Email delivery is not configured (SMTP_URL).');
    }
    // Development / demo / test without an override: log WITHOUT the token
    // link (never write credential material to logs — round 4, N9).
    this.logger.log(`[dev-mail] to=${message.to} subject="${message.subject}"`);
  }
}

// ── Message templates ────────────────────────────────────────────────────

const appUrl = (): string => process.env.APP_URL ?? 'http://localhost:3000';

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);

const wrap = (title: string, body: string): string =>
  `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:36rem">` +
  `<h2 style="color:#1e3a5f">Church Connect</h2><p><strong>${escapeHtml(title)}</strong></p>${body}` +
  `<p style="color:#667;font-size:.85rem">If you did not expect this email, you can ignore it.</p></body></html>`;

export function verifyEmailMessage(to: string, name: string, token: string): MailMessage {
  const url = `${appUrl()}/verify-email?token=${token}`;
  return {
    to,
    subject: 'Verify your Church Connect account',
    text: `Hello ${name},

Confirm your email address to activate your account:
${url}

The link expires in 24 hours and can be used once.`,
    html: wrap(
      `Hello ${name},`,
      `<p>Confirm your email address to activate your account:</p>` +
        `<p><a href="${escapeHtml(url)}">Verify my email</a></p>` +
        `<p>The link expires in 24 hours and can be used once.</p>`,
    ),
  };
}

export function passwordResetMessage(to: string, token: string): MailMessage {
  const url = `${appUrl()}/reset-password?token=${token}`;
  return {
    to,
    subject: 'Reset your Church Connect password',
    text: `A password reset was requested for your account.

Set a new password:
${url}

The link expires in 30 minutes. If you did not request it, ignore this email — your password stays unchanged.`,
    html: wrap(
      'A password reset was requested for your account.',
      `<p>Set a new password:</p><p><a href="${escapeHtml(url)}">Choose a new password</a></p>` +
        `<p>The link expires in 30 minutes. If you did not request it, ignore this email — your password stays unchanged.</p>`,
    ),
  };
}

export function staffInviteMessage(to: string, churchName: string, token: string): MailMessage {
  const url = `${appUrl()}/accept-invite?token=${token}`;
  return {
    to,
    subject: `You have been invited to ${churchName} on Church Connect`,
    text: `You have been invited to join ${churchName} on Church Connect.

Accept the invitation and set your password:
${url}

The invitation expires in 7 days.`,
    html: wrap(
      `You have been invited to join ${churchName} on Church Connect.`,
      `<p>Accept the invitation and set your password:</p><p><a href="${escapeHtml(url)}">Accept invitation</a></p>` +
        `<p>The invitation expires in 7 days.</p>`,
    ),
  };
}
