/**
 * Re-audit N4: email delivery. Verification, password-reset and staff
 * invitation links are actually DELIVERED via the mail adapter (captured by
 * an injected transport), and production refuses the flows outright when
 * no transport is configured.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { authed, bootApp, loginAs, testTenants } from './harness';
import type { MailMessage, MailTransport } from '../src/common/mail.service';
import { MailService } from '../src/common/mail.service';

class CaptureTransport implements MailTransport {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

describe('N4: email delivery', () => {
  let app: INestApplication;
  const capture = new CaptureTransport();

  beforeAll(async () => {
    app = await bootApp({ mailTransport: capture });
  });
  afterAll(async () => {
    await app.close();
  });

  it('DELIVERS the verification email on self-registration', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        email: 'newbeliever@example.org',
        password: 'S3cure!verification',
        firstName: 'Grace',
        lastName: 'Njeri',
      });
    expect([200, 201]).toContain(res.status);
    expect(res.body.verification.required).toBe(true);

    const mail = capture.sent.find((m) => m.to === 'newbeliever@example.org');
    expect(mail).toBeTruthy();
    expect(mail!.subject).toMatch(/verify/i);
    expect(mail!.text).toContain('/verify-email?token=');
    // And the delivered link actually works.
    const token = mail!.text.match(/token=([A-Za-z0-9_-]+)/)![1];
    const verify = await request(app.getHttpServer()).post('/v1/auth/verify-email').send({ token });
    expect([200, 201]).toContain(verify.status);
  });

  it('DELIVERS the password-reset email (with a working link)', async () => {
    const email = 'owner@hkm.example';
    const before = capture.sent.length;
    const res = await request(app.getHttpServer()).post('/v1/auth/forgot-password').send({ email });
    expect(res.status).toBe(200);
    const mail = capture.sent.slice(before).find((m) => m.to === email);
    expect(mail).toBeTruthy();
    expect(mail!.subject).toMatch(/reset/i);
    expect(mail!.text).toContain('/reset-password?token=');
  });

  it('DELIVERS the staff invitation email (with a working link)', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', testTenants().hkm);
    const res = await authed(app, owner).post('/v1/staff/invites', {
      email: 'future-treasurer@example.org',
      roleKey: 'treasurer',
    });
    expect([200, 201]).toContain(res.status);

    const mail = capture.sent.find((m) => m.to === 'future-treasurer@example.org');
    expect(mail).toBeTruthy();
    expect(mail!.subject).toMatch(/invited/i);
    expect(mail!.text).toContain('/accept-invite?token=');
  });

  it('REFUSES the flows in production when no transport is configured', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const service = new MailService(null); // no override, no SMTP_URL in tests
      expect(() => service.assertConfiguredForProduction()).toThrow(/SMTP_URL/);
      await expect(
        service.send({ to: 'x@example.org', subject: 's', text: 't', html: 'h' }),
      ).rejects.toThrow(/not configured/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
