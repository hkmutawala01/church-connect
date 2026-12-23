/**
 * M-Pesa giving lifecycle (Safaricom Daraja, live or simulated).
 *
 * Integrity rules:
 *   1. A member-initiated M-Pesa gift starts as PENDING — no receipt, no
 *      ledger entry, nothing counted — until Safaricom's callback CONFIRMS
 *      the payment.
 *   2. Callbacks are idempotent (payment_callbacks unique on
 *      provider+ref+hash — a replayed callback can never double-post).
 *   3. The confirmed amount is verified against the initiated amount; a
 *      mismatch fails the payment and is audit-logged for review.
 *   4. The receipt + balanced journal entry are only issued after verified
 *      confirmation, in the same transaction that completes the donation.
 *
 * Simulated mode (no Daraja credentials configured) keeps the exact same
 * state machine for development/CI: initiation returns a simulated
 * reference and the callback endpoint can be driven by tests.
 */
import { Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import {
  type Db,
  type DbOrTx,
  donations,
  funds,
  paymentCallbacks,
  paymentTransactions,
  runAsTenant,
} from '@church-connect/database';
import { toMinorUnits, fromMinorUnits } from '@church-connect/validation';
import { generateOpaqueToken } from '@church-connect/auth';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';
import { DarajaClient, DarajaError, loadDarajaConfig, normaliseMsisdn } from './daraja.client';
import { completeDonationLedger } from './donation-ledger';

/** Safaricom STK transaction limits (KES) — enforced before initiation. */
const MPESA_MIN_MINOR = 100; // KES 1.00
const MPESA_MAX_MINOR = 70_000_000; // KES 700,000 (Daraja per-transaction ceiling)

export interface InitiateMpesaInput {
  memberId?: string;
  fundId: string;
  amount: string;
  phone: string;
  notes?: string;
}

@Injectable()
export class MpesaService {
  private readonly liveClient: DarajaClient | null;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {
    const config = loadDarajaConfig();
    this.liveClient = config ? new DarajaClient(config) : null;
  }

  get mode(): 'live' | 'simulated' {
    return this.liveClient ? 'live' : 'simulated';
  }

  /**
   * Start an M-Pesa gift: pending donation + initiated payment + (live)
   * STK push to the member's phone. Nothing is receipted or posted yet.
   */
  async initiate(tenantId: string, userId: string, input: InitiateMpesaInput) {
    const amountMinor = toMinorUnits(input.amount); // throws on malformed input
    if (amountMinor < MPESA_MIN_MINOR) throw new ServiceUnavailableException('Minimum M-Pesa gift is KES 1.00.');
    if (amountMinor > MPESA_MAX_MINOR) throw new ServiceUnavailableException('Amount exceeds the M-Pesa per-transaction limit.');
    const phone = normaliseMsisdn(input.phone);
    const amount = fromMinorUnits(amountMinor);
    const donationDate = new Date().toISOString().slice(0, 10);

    // Resolve the fund (and its income account) before anything is written.
    const fund = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ id: funds.id, name: funds.name, accountId: funds.accountId, isActive: funds.isActive })
        .from(funds)
        .where(and(eq(funds.id, input.fundId), eq(funds.tenantId, tenantId)))
        .limit(1);
      return row;
    }, userId);
    if (!fund || !fund.accountId || !fund.isActive) {
      throw new NotFoundException('Fund not found, inactive or not linked to an income account.');
    }

    // Live mode: ask Safaricom for the STK prompt FIRST; if Daraja refuses
    // (bad phone, limits, outage) nothing is persisted as a result.
    let providerRef: string;
    let customerMessage: string;
    let mode: 'live' | 'simulated';
    if (this.liveClient) {
      try {
        const push = await this.liveClient.stkPush({
          amountMinor,
          phone,
          accountReference: fund.name.slice(0, 12),
          description: 'Church giving',
          tenantId,
        });
        providerRef = push.checkoutRequestId;
        customerMessage = push.customerMessage;
        mode = 'live';
      } catch (err) {
        await this.audit.record({
          action: 'payments.mpesa.initiation_failed',
          tenantId,
          actorId: userId,
          resourceType: 'payment_transaction',
          metadata: { reason: (err as Error).message, amount, fundId: input.fundId },
        });
        throw new ServiceUnavailableException(`Could not start the M-Pesa prompt: ${(err as Error).message}`);
      }
    } else {
      providerRef = `SIM-${generateOpaqueToken(16)}`;
      customerMessage = 'Simulated M-Pesa prompt (no live Daraja credentials configured).';
      mode = 'simulated';
    }

    const created = await runAsTenant(this.db, tenantId, async (tx) => {
      const [donation] = await tx
        .insert(donations)
        .values({
          tenantId,
          memberId: input.memberId,
          fundId: fund.id,
          amount,
          channel: 'mobile_money',
          donationDate,
          status: 'pending',
          notes: input.notes,
        })
        .returning({ id: donations.id });

      const [payment] = await tx
        .insert(paymentTransactions)
        .values({
          tenantId,
          donationId: donation.id,
          provider: 'mpesa',
          providerRef,
          status: 'initiated',
          amount,
          payload: JSON.stringify({ mode, phone, fundId: fund.id, initiatedBy: userId }),
        })
        .returning({ id: paymentTransactions.id, providerRef: paymentTransactions.providerRef });

      return { donation, payment };
    }, userId);

    await this.audit.record({
      action: 'payments.mpesa.initiated',
      tenantId,
      actorId: userId,
      resourceType: 'payment_transaction',
      resourceId: created.payment.id,
      metadata: { donationId: created.donation.id, providerRef, amount, mode, phone },
    });

    return {
      donationId: created.donation.id,
      paymentId: created.payment.id,
      providerRef,
      status: 'initiated',
      mode,
      customerMessage,
    };
  }

  /** Poll endpoint for the member app. */
  async status(tenantId: string, userId: string, paymentId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({
          paymentId: paymentTransactions.id,
          providerRef: paymentTransactions.providerRef,
          status: paymentTransactions.status,
          amount: paymentTransactions.amount,
          currency: paymentTransactions.currency,
          createdAt: paymentTransactions.createdAt,
          donationId: donations.id,
          donationStatus: donations.status,
          fundName: funds.name,
        })
        .from(paymentTransactions)
        .innerJoin(donations, eq(donations.id, paymentTransactions.donationId))
        .innerJoin(funds, eq(funds.id, donations.fundId))
        .where(and(eq(paymentTransactions.id, paymentId), eq(paymentTransactions.tenantId, tenantId)))
        .limit(1);
      if (!row) throw new NotFoundException('Payment not found.');
      return row;
    }, userId);
  }

  /**
   * Safaricom callback (POST /v1/payments/mpesa/callback/:tenantId).
   * Always answers 200 {ResultCode:0} unless the payload is malformed, so
   * Safaricom does not retry forever; unknown refs are logged and accepted.
   */
  async handleCallback(tenantId: string, rawBody: unknown): Promise<{ ResultCode: number; ResultDesc: string }> {
    const cb = this.parseCallback(rawBody);
    if (!cb) return { ResultCode: 0, ResultDesc: 'Accepted (unrecognised payload)' };

    // Idempotency: one hash = one processing. A replayed callback hits the
    // unique index and is acknowledged without side effects.
    const payloadHash = createHash('sha256').update(JSON.stringify(rawBody)).digest('hex');
    const firstSeen = await runAsTenant(this.db, tenantId, async (tx) => {
      try {
        await tx.insert(paymentCallbacks).values({
          tenantId,
          provider: 'mpesa',
          externalRef: cb.checkoutRequestId,
          payloadHash,
          outcome: 'processed',
        });
        return true;
      } catch {
        return false;
      }
    });
    if (!firstSeen) return { ResultCode: 0, ResultDesc: 'Duplicate callback — already processed' };

    const outcome = await runAsTenant(this.db, tenantId, async (tx) => {
      const [payment] = await tx
        .select({
          id: paymentTransactions.id,
          donationId: paymentTransactions.donationId,
          status: paymentTransactions.status,
          amount: paymentTransactions.amount,
        })
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.provider, 'mpesa'),
            eq(paymentTransactions.providerRef, cb.checkoutRequestId),
            eq(paymentTransactions.tenantId, tenantId),
          ),
        )
        .limit(1);
      if (!payment || !payment.donationId) return { kind: 'unknown_ref' as const };
      if (payment.status !== 'initiated') return { kind: 'already_final' as const };

      if (cb.resultCode === 0) {
        // Verify the confirmed amount matches what we initiated.
        if (cb.amount != null && Math.abs(Number(cb.amount) - Number(payment.amount)) > 0.009) {
          await this.finalise(tx, payment.id, payment.donationId, 'failed', {
            reason: 'amount_mismatch',
            confirmedAmount: cb.amount,
          });
          return { kind: 'amount_mismatch' as const, payment };
        }
        const ledger = await this.completePayment(tx, tenantId, payment.id, payment.donationId, cb.mpesaReceiptNumber);
        return { kind: 'completed' as const, payment, ledger };
      }

      await this.finalise(tx, payment.id, payment.donationId, 'failed', { reason: cb.resultDesc });
      return { kind: 'failed' as const, payment };
    });

    const auditAction =
      outcome.kind === 'completed' ? 'payments.mpesa.completed'
      : outcome.kind === 'failed' ? 'payments.mpesa.failed'
      : outcome.kind === 'amount_mismatch' ? 'payments.mpesa.amount_mismatch'
      : 'payments.mpesa.unknown_ref';
    await this.audit.record({
      action: auditAction,
      tenantId,
      resourceType: 'payment_transaction',
      resourceId: 'payment' in outcome && outcome.payment ? outcome.payment.id : cb.checkoutRequestId,
      metadata:
        outcome.kind === 'completed'
          ? { providerRef: cb.checkoutRequestId, receiptNumber: outcome.ledger.receiptNumber, mpesaReceiptNumber: cb.mpesaReceiptNumber }
          : { providerRef: cb.checkoutRequestId, resultCode: cb.resultCode, resultDesc: cb.resultDesc },
    });

    return { ResultCode: 0, ResultDesc: 'Accepted' };
  }

  /**
   * Reconciliation sweep: payments still `initiated` after 3 minutes are
   * queried at Daraja (live mode) and finalised from the query result.
   * In simulated mode the sweep only reports counts — test/demo flows drive
   * state through the callback endpoint itself.
   */
  async reconcile(tenantId: string, userId: string): Promise<{ mode: string; checked: number; completed: number; failed: number; stillPending: number }> {
    const stale = await runAsTenant(this.db, tenantId, async (tx) => {
      const cutoff = new Date(Date.now() - 3 * 60 * 1000);
      return tx
        .select({
          id: paymentTransactions.id,
          donationId: paymentTransactions.donationId,
          providerRef: paymentTransactions.providerRef,
          amount: paymentTransactions.amount,
          status: paymentTransactions.status,
        })
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.tenantId, tenantId),
            eq(paymentTransactions.provider, 'mpesa'),
            eq(paymentTransactions.status, 'initiated'),
            lt(paymentTransactions.createdAt, cutoff),
          ),
        )
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(200);
    }, userId);

    let completed = 0;
    let failed = 0;
    let stillPending = 0;

    for (const payment of stale) {
      if (!this.liveClient) {
        stillPending += 1;
        continue;
      }
      try {
        const query = await this.liveClient.stkQuery(payment.providerRef);
        if (query.resultCode === '0') {
          await runAsTenant(this.db, tenantId, async (tx) => {
            const [fresh] = await tx
              .select({ status: paymentTransactions.status })
              .from(paymentTransactions)
              .where(eq(paymentTransactions.id, payment.id))
              .limit(1);
            if (fresh?.status !== 'initiated' || !payment.donationId) return;
            await this.completePayment(tx, tenantId, payment.id, payment.donationId, query.mpesaReceiptNumber);
          });
          completed += 1;
        } else if (query.resultCode === '1032' || query.resultCode === '1037' || query.resultCode === '2001') {
          // Cancelled by user / timeout / insufficient funds → failed.
          await runAsTenant(this.db, tenantId, async (tx) => {
            if (!payment.donationId) return;
            await this.finalise(tx, payment.id, payment.donationId, 'failed', { reason: query.resultDesc });
          });
          failed += 1;
        } else {
          stillPending += 1;
        }
      } catch (err) {
        if (err instanceof DarajaError) {
          stillPending += 1;
        } else {
          throw err;
        }
      }
    }

    return { mode: this.mode, checked: stale.length, completed, failed, stillPending };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private parseCallback(body: unknown): {
    checkoutRequestId: string;
    merchantRequestId: string;
    resultCode: number;
    resultDesc: string;
    amount?: number;
    mpesaReceiptNumber?: string;
  } | null {
    const stk = (body as { Body?: { stkCallback?: Record<string, unknown> } })?.Body?.stkCallback;
    if (!stk || typeof stk.CheckoutRequestID !== 'string') return null;
    const items = Array.isArray((stk as { CallbackMetadata?: { Item?: unknown[] } }).CallbackMetadata?.Item)
      ? ((stk as { CallbackMetadata: { Item: Record<string, unknown>[] } }).CallbackMetadata.Item)
      : [];
    const amountItem = items.find((i) => i.Name === 'Amount');
    const receiptItem = items.find((i) => i.Name === 'MpesaReceiptNumber');
    return {
      checkoutRequestId: stk.CheckoutRequestID,
      merchantRequestId: String(stk.MerchantRequestID ?? ''),
      resultCode: Number(stk.ResultCode ?? 1),
      resultDesc: String(stk.ResultDesc ?? ''),
      amount: amountItem != null ? Number(amountItem.Value) : undefined,
      mpesaReceiptNumber: receiptItem ? String(receiptItem.Value) : undefined,
    };
  }

  /** Complete payment + donation, then receipt + ledger — one transaction. */
  private async completePayment(
    tx: DbOrTx,
    tenantId: string,
    paymentId: string,
    donationId: string,
    mpesaReceiptNumber?: string,
  ) {
    const [donation] = await tx
      .select({
        id: donations.id,
        fundId: donations.fundId,
        amount: donations.amount,
        channel: donations.channel,
        donationDate: donations.donationDate,
        status: donations.status,
      })
      .from(donations)
      .where(eq(donations.id, donationId))
      .limit(1);
    if (!donation) throw new NotFoundException('Donation for payment not found.');
    if (donation.status === 'completed') {
      // Donation was already completed (e.g. via reconciliation) — just sync the payment row.
      await tx.update(paymentTransactions).set({ status: 'completed' }).where(eq(paymentTransactions.id, paymentId));
      return { receiptId: '', receiptNumber: '', journalEntryId: '' };
    }

    const [fund] = await tx
      .select({ id: funds.id, name: funds.name, accountId: funds.accountId })
      .from(funds)
      .where(eq(funds.id, donation.fundId))
      .limit(1);
    if (!fund?.accountId) throw new NotFoundException('Fund account missing for donation.');

    await tx
      .update(paymentTransactions)
      .set({
        status: 'completed',
        payload: sql`${paymentTransactions.payload} || ${JSON.stringify({ mpesaReceiptNumber: mpesaReceiptNumber ?? null, completedAt: new Date().toISOString() })}`,
      })
      .where(eq(paymentTransactions.id, paymentId));
    await tx.update(donations).set({ status: 'completed' }).where(eq(donations.id, donationId));

    return completeDonationLedger(tx, {
      tenantId,
      donationId: donation.id,
      fundId: fund.id,
      fundName: fund.name,
      fundAccountId: fund.accountId,
      amount: donation.amount,
      channel: donation.channel,
      donationDate: donation.donationDate,
    });
  }

  /** Fail payment + donation (never touches the ledger — nothing was posted). */
  private async finalise(
    tx: DbOrTx,
    paymentId: string,
    donationId: string,
    status: 'failed',
    detail: Record<string, unknown>,
  ) {
    await tx
      .update(paymentTransactions)
      .set({
        status,
        payload: sql`${paymentTransactions.payload} || ${JSON.stringify({ failure: detail, failedAt: new Date().toISOString() })}`,
      })
      .where(eq(paymentTransactions.id, paymentId));
    await tx.update(donations).set({ status: 'failed' }).where(eq(donations.id, donationId));
  }
}
