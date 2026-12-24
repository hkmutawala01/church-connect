/**
 * M-Pesa giving lifecycle (Safaricom Daraja, live or simulated).
 *
 * Integrity rules (audit C1 remediation — callbacks are NOTIFICATIONS, never proof):
 *   1. A member-initiated M-Pesa gift starts PENDING — no receipt, no
 *      ledger entry, nothing counted — until the payment is CONFIRMED.
 *   2. In LIVE mode a success callback alone completes nothing: the
 *      CheckoutRequestID is independently re-verified against Daraja's own
 *      transaction-status query BEFORE the receipt and ledger entry are
 *      posted. A callback whose claim the provider denies (or cannot yet
 *      confirm) leaves the payment PENDING — the reconciliation sweep is
 *      the arbiter and re-verifies later.
 *   3. Essential confirmation fields (Amount, MpesaReceiptNumber) are
 *      REQUIRED in live mode; a sparse success payload is not confirmable.
 *   4. Callbacks are idempotent (payment_callbacks unique on
 *      provider+ref+hash — a replayed callback can never double-post).
 *   5. The confirmed amount is verified against the initiated amount; a
 *      mismatch fails the payment and is audit-logged for review.
 *   6. The receipt + balanced journal entry are only issued after verified
 *      confirmation, in the same transaction that completes the donation.
 *   7. Reversals (audit H2) post an append-only MIRROR journal entry —
 *      completed entries are never edited — and are idempotent: at most one
 *      active reversal per payment (DB partial unique index).
 *
 * Simulated mode (no Daraja credentials configured) keeps the exact same
 * state machine for development/CI: initiation returns a simulated
 * reference and the callback endpoint drives state — there is no provider
 * to ask, so the callback is the (trusted-by-construction) confirmation.
 */
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import {
  type Db,
  type DbOrTx,
  donations,
  funds,
  members,
  paymentCallbacks,
  paymentReversals,
  paymentTransactions,
  runAsTenant,
} from '@church-connect/database';
import { toMinorUnits, fromMinorUnits } from '@church-connect/validation';
import { generateOpaqueToken } from '@church-connect/auth';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';
import { DarajaClient, DarajaError, loadDarajaConfig, normaliseMsisdn, DARAJA_CLIENT_OVERRIDE } from './daraja.client';
import { MpesaSettingsService } from './mpesa-settings.service';
import { completeDonationLedger, reverseDonationLedger } from './donation-ledger';

/** Safaricom STK transaction limits (KES) — enforced before initiation. */
const MPESA_MIN_MINOR = 100; // KES 1.00
const MPESA_MAX_MINOR = 70_000_000; // KES 700,000 (Daraja per-transaction ceiling)

export interface InitiateMpesaInput {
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
    private readonly mpesaSettings: MpesaSettingsService,
    /** Test seam: a stubbed Daraja client to drive LIVE-mode verification paths. */
    @Optional()
    @Inject(DARAJA_CLIENT_OVERRIDE)
    clientOverride?: DarajaClient | null,
  ) {
    const config = loadDarajaConfig();
    this.liveClient = clientOverride ?? (config ? new DarajaClient(config) : null);
  }

  get mode(): 'live' | 'simulated' {
    return this.liveClient ? 'live' : 'simulated';
  }

  /**
   * C6 (audit 1): every church gets its OWN paybill when it has stored
   * credentials (tenant_mpesa_settings, encrypted at rest); deployments
   * without tenant credentials fall back to the global Daraja
   * configuration, then to simulated (refused in production below).
   */
  private async clientFor(tenantId: string): Promise<DarajaClient | null> {
    return (await this.mpesaSettings.resolve(tenantId)) ?? this.liveClient;
  }

  /** Per-tenant mode for audit metadata. */
  private async modeFor(tenantId: string): Promise<'live' | 'simulated'> {
    return (await this.clientFor(tenantId)) ? 'live' : 'simulated';
  }

  /**
   * C1 (audit round 5): a deployment without Daraja credentials must never
   * accept money traffic. Previously production silently fell back to
   * simulated mode — in which the callback IS the trusted confirmation —
   * so a forged callback could complete a gift. Refuse instead.
   * MPESA_ALLOW_SIMULATED=explicitly-acknowledged-simulation is the
   * documented escape hatch for staging environments.
   */
  private async assertMoneySafe(tenantId?: string): Promise<void> {
    if (tenantId && (await this.clientFor(tenantId))) return;
    if (!tenantId && this.liveClient) return;
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.MPESA_ALLOW_SIMULATED !== 'explicitly-acknowledged-simulation'
    ) {
      throw new ServiceUnavailableException(
        'M-Pesa is not configured on this deployment (no Daraja credentials). ' +
          'Money operations are refused rather than running in simulated mode, ' +
          'where a forged callback could complete a gift. Configure MPESA_SHORTCODE / ' +
          'MPESA_PASSKEY / MPESA_ENV, or set MPESA_ALLOW_SIMULATED=explicitly-acknowledged-simulation on a staging system.',
      );
    }
  }

  /**
   * Start an M-Pesa gift: pending donation + initiated payment + (live)
   * STK push to the member's phone. Nothing is receipted or posted yet.
   */
  async initiate(tenantId: string, userId: string, input: InitiateMpesaInput) {
    await this.assertMoneySafe(tenantId);
    const requestedMinor = toMinorUnits(input.amount); // throws on malformed input
    if (requestedMinor < MPESA_MIN_MINOR) throw new ServiceUnavailableException('Minimum M-Pesa gift is KES 1.00.');
    if (requestedMinor > MPESA_MAX_MINOR) throw new ServiceUnavailableException('Amount exceeds the M-Pesa per-transaction limit.');
    const phone = normaliseMsisdn(input.phone);
    // C2 (audit round 5): Kenyan M-Pesa STK prompts are WHOLE shillings —
    // the member confirms the rounded total on their phone. The donation
    // records the amount actually charged, so the STK prompt, the callback
    // and the ledger agree (previously a KES 10.50 gift was charged 11 and
    // then marked failed on the amount check).
    const amountMinor = Math.round(requestedMinor / 100) * 100;
    const amount = fromMinorUnits(amountMinor);
    const requestedAmount = fromMinorUnits(requestedMinor);
    const donationDate = new Date().toISOString().slice(0, 10);

    // Resolve the giving identity from the authenticated account. A client
    // cannot choose a different member or create an unlinked gift.
    const [member] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx.select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1),
    userId);
    if (!member) throw new BadRequestException('Link this account to a church member record before giving.');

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
    const client = await this.clientFor(tenantId);
    if (client) {
      try {
        const push = await client.stkPush({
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
          memberId: member.id,
          fundId: fund.id,
          amount,
          channel: 'mobile_money',
          donationDate,
          status: 'pending',
          notes:
            requestedMinor === amountMinor
              ? input.notes
              : [input.notes, `Charged KES ${amount} (rounded from ${requestedAmount})`].filter(Boolean).join(' — '),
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
    const [member] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx.select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1),
    userId);
    if (!member) throw new NotFoundException('Payment not found.');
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
        .where(and(
          eq(paymentTransactions.id, paymentId),
          eq(paymentTransactions.tenantId, tenantId),
          eq(donations.memberId, member.id),
        ))
        .limit(1);
      if (!row) throw new NotFoundException('Payment not found.');
      return row;
    }, userId);
  }

  /**
   * Safaricom callback (POST /v1/payments/mpesa/callback/:tenantId) — a
   * NOTIFICATION, not proof. In live mode a success claim is completed ONLY
   * after Daraja's own transaction-status query confirms it. Always answers
   * 200 {ResultCode:0} unless the payload is malformed, so Safaricom does
   * not retry forever; unknown refs are logged and accepted.
   */
  async handleCallback(tenantId: string, rawBody: unknown): Promise<{ ResultCode: number; ResultDesc: string }> {
    await this.assertMoneySafe(tenantId); // C1: no trusted-callback processing without credentials
    const cb = this.parseCallback(rawBody);
    if (!cb) return { ResultCode: 0, ResultDesc: 'Accepted (unrecognised payload)' };

    // Idempotency: one hash = one COMPLETE processing. H11 (audit round 5):
    // the row is first recorded as 'received' and only flipped to
    // 'processed' after the outcome is durable. A crash or transient error
    // mid-processing leaves 'received' — Safaricom's retry then REPROCESSES
    // it instead of being dropped (the completion path is itself idempotent
    // via the status re-check).
    const payloadHash = createHash('sha256').update(JSON.stringify(rawBody)).digest('hex');
    const firstSeen = await runAsTenant(this.db, tenantId, async (tx) => {
      try {
        await tx.insert(paymentCallbacks).values({
          tenantId,
          provider: 'mpesa',
          externalRef: cb.checkoutRequestId,
          payloadHash,
          outcome: 'received',
        });
        return true;
      } catch {
        // The insert transaction is now aborted (a duplicate hash, or a
        // transient error) — never query inside it; decide below instead.
        return false;
      }
    });
    if (!firstSeen) {
      // A duplicate payload hash: fully processed → ignore; still
      // 'received' → a previous attempt died mid-processing, so RETRY it
      // (the completion path is itself idempotent via the status re-check).
      const [existing] = await runAsTenant(this.db, tenantId, async (tx) =>
        tx
          .select({ outcome: paymentCallbacks.outcome })
          .from(paymentCallbacks)
          .where(eq(paymentCallbacks.payloadHash, payloadHash))
          .limit(1),
      );
      if (existing?.outcome !== 'received') {
        return { ResultCode: 0, ResultDesc: 'Duplicate callback — already processed' };
      }
    }

    try {
      const result = await this.processCallback(tenantId, cb, payloadHash);
      await runAsTenant(this.db, tenantId, async (tx) => {
        await tx
          .update(paymentCallbacks)
          .set({ outcome: 'processed' })
          .where(eq(paymentCallbacks.payloadHash, payloadHash));
      });
      return result;
    } catch (err) {
      // H11: the recording was made too early — roll it back so the
      // provider's retry is processed fresh instead of being dropped.
      await runAsTenant(this.db, tenantId, async (tx) => {
        await tx.delete(paymentCallbacks).where(eq(paymentCallbacks.payloadHash, payloadHash));
      }).catch(() => undefined);
      throw err;
    }
  }

  private async processCallback(
    tenantId: string,
    cb: NonNullable<ReturnType<MpesaService['parseCallback']>>,
    payloadHash: string,
  ): Promise<{ ResultCode: number; ResultDesc: string }> {
    const callbackClient = await this.clientFor(tenantId);

    const payment = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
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
      return row;
    });

    if (!payment || !payment.donationId) {
      await this.audit.record({
        action: 'payments.mpesa.unknown_ref',
        tenantId,
        resourceType: 'payment_transaction',
        resourceId: cb.checkoutRequestId,
        metadata: { providerRef: cb.checkoutRequestId, resultCode: cb.resultCode, resultDesc: cb.resultDesc },
      });
      return { ResultCode: 0, ResultDesc: 'Accepted' };
    }
    if (payment.status !== 'initiated') {
      // already completed / failed / reversed — nothing to do.
      return { ResultCode: 0, ResultDesc: 'Accepted (already final)' };
    }

    // M7 (audit 1): a failure claim on a LIVE payment must be confirmed by
    // the provider before it is applied. A forged failure on a transaction
    // the customer actually PAID would destroy their receipt while the
    // money was collected — the same harm the audit called out for cents.
    if (cb.resultCode !== 0) {
      if (callbackClient) {
        try {
          const query = await callbackClient.stkQuery(cb.checkoutRequestId);
          if (query.resultCode === '0') {
            // The provider says SUCCESS — the failure claim is contradicted.
            // Never apply it; hold for the reconciliation sweep, which will
            // complete the payment through the verified query path.
            await this.audit.record({
              action: 'payments.mpesa.failure_claim_contradicted',
              tenantId,
              resourceType: 'payment_transaction',
              resourceId: payment.id,
              metadata: {
                providerRef: cb.checkoutRequestId,
                claimedResult: cb.resultCode,
                claimedDesc: cb.resultDesc,
                providerResultCode: query.resultCode,
              },
            });
            return { ResultCode: 0, ResultDesc: 'Accepted — held for verification' };
          }
          // Provider confirms the failure — safe to finalise.
        } catch (err) {
          if (err instanceof DarajaError) {
            // Cannot verify — fail closed: the payment stays `initiated`
            // and reconciliation re-verifies when Daraja recovers.
            await this.audit.record({
              action: 'payments.mpesa.failure_claim_unverifiable',
              tenantId,
              resourceType: 'payment_transaction',
              resourceId: payment.id,
              metadata: { providerRef: cb.checkoutRequestId, error: (err as Error).message },
            });
            return { ResultCode: 0, ResultDesc: 'Accepted — held for verification' };
          }
          throw err;
        }
      }
      await runAsTenant(this.db, tenantId, async (tx) => {
        await this.finalise(tx, payment.id, payment.donationId!, 'failed', { reason: cb.resultDesc });
      });
      await this.audit.record({
        action: 'payments.mpesa.failed',
        tenantId,
        resourceType: 'payment_transaction',
        resourceId: payment.id,
        metadata: { providerRef: cb.checkoutRequestId, resultCode: cb.resultCode, resultDesc: cb.resultDesc, verified: await this.modeFor(tenantId) },
      });
      return { ResultCode: 0, ResultDesc: 'Accepted' };
    }

    // ── SUCCESS claim ── independently verify before any money moves. ──────
    let verification:
      | { kind: 'confirmed'; receipt?: string; receiptProvenance: 'provider_query' | 'callback' | 'simulated' }
      | { kind: 'not_confirmable'; reason: string; detail: Record<string, unknown> };

    if (callbackClient) {
      // Essential confirmation fields are REQUIRED in live mode — a sparse
      // success payload is not confirmable.
      if (cb.amount == null || cb.mpesaReceiptNumber == null) {
        verification = {
          kind: 'not_confirmable',
          reason: 'incomplete_callback',
          detail: { hasAmount: cb.amount != null, hasReceipt: cb.mpesaReceiptNumber != null },
        };
      } else {
        try {
          const query = await callbackClient.stkQuery(cb.checkoutRequestId);
          if (query.resultCode === '0') {
            // Provider confirms. Cross-check receipts when the query exposes one.
            if (
              query.mpesaReceiptNumber &&
              cb.mpesaReceiptNumber &&
              query.mpesaReceiptNumber !== cb.mpesaReceiptNumber
            ) {
              verification = {
                kind: 'not_confirmable',
                reason: 'receipt_mismatch',
                detail: { callbackReceipt: cb.mpesaReceiptNumber, queryReceipt: query.mpesaReceiptNumber },
              };
            } else if (query.mpesaReceiptNumber) {
              // Provider-confirmed receipt: the permanent payment reference
              // comes from Daraja's own transaction record.
              verification = { kind: 'confirmed', receipt: query.mpesaReceiptNumber, receiptProvenance: 'provider_query' };
            } else {
              // Transaction confirmed by the provider, but the receipt
              // number itself is only callback-supplied metadata — keep the
              // distinction in the payload so later reconciliation can
              // re-verify it against an authoritative record.
              verification = { kind: 'confirmed', receipt: cb.mpesaReceiptNumber, receiptProvenance: 'callback' };
            }
          } else {
            // The PROVIDER denies the success the callback claims. Do not
            // complete AND do not destroy the payment: leave it pending for
            // the reconciliation sweep (the provider is re-queried there).
            verification = {
              kind: 'not_confirmable',
              reason: 'provider_query_denied',
              detail: { queryResultCode: query.resultCode, queryResultDesc: query.resultDesc },
            };
          }
        } catch (err) {
          if (err instanceof DarajaError) {
            // Daraja unreachable — FAIL CLOSED: nothing completes while we
            // cannot verify. The payment stays pending; reconciliation
            // re-verifies when Daraja recovers.
            verification = { kind: 'not_confirmable', reason: 'verification_unavailable', detail: { error: err.message } };
          } else {
            throw err;
          }
        }
      }
    } else {
      // Simulated mode: no provider to ask — the callback IS the trusted
      // confirmation (by construction: only tests/dev drive it).
      verification = { kind: 'confirmed', receipt: cb.mpesaReceiptNumber, receiptProvenance: 'simulated' };
    }

    if (verification.kind === 'not_confirmable') {
      // Never 4xx/5xx to Safaricom (it would retry forever); the payment
      // simply stays `initiated` and the audit trail carries the mismatch.
      await this.audit.record({
        action: 'payments.mpesa.callback_not_confirmable',
        tenantId,
        resourceType: 'payment_transaction',
        resourceId: payment.id,
        metadata: { providerRef: cb.checkoutRequestId, ...verification.detail, reason: verification.reason },
      });
      return { ResultCode: 0, ResultDesc: 'Accepted — held for verification' };
    }

    const receipt = verification.receipt;
    const outcome = await runAsTenant(this.db, tenantId, async (tx) => {
      // Re-check status: a concurrent reconciliation may have completed this
      // payment while we were verifying (or vice versa) — exactly once wins.
      // H12 (audit 1): the re-check LOCKS the row — two concurrent
      // verifications of the same payment must serialise, or both pass the
      // status check and both post their ledger entry.
      const [fresh] = await tx
        .select({ status: paymentTransactions.status })
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, payment.id))
        .limit(1)
        .for('update');
      if (fresh?.status !== 'initiated') return { kind: 'already_final' as const };

      // Verify the confirmed amount matches what we initiated.
      if (cb.amount != null && Math.abs(Number(cb.amount) - Number(payment.amount)) > 0.009) {
        await this.finalise(tx, payment.id, payment.donationId!, 'failed', {
          reason: 'amount_mismatch',
          confirmedAmount: cb.amount,
        });
        return { kind: 'amount_mismatch' as const, payment };
      }
      const ledger = await this.completePayment(tx, tenantId, payment.id, payment.donationId!, receipt, verification.receiptProvenance);
      return { kind: 'completed' as const, payment, ledger, receiptProvenance: verification.receiptProvenance };
    });

    const auditAction =
      outcome.kind === 'completed' ? 'payments.mpesa.completed'
      : outcome.kind === 'amount_mismatch' ? 'payments.mpesa.amount_mismatch'
      : 'payments.mpesa.already_final';
    if (outcome.kind !== 'already_final') {
      await this.audit.record({
        action: auditAction,
        tenantId,
        resourceType: 'payment_transaction',
        resourceId: outcome.payment.id,
        metadata:
          outcome.kind === 'completed'
            ? {
                providerRef: cb.checkoutRequestId,
                receiptNumber: outcome.ledger.receiptNumber,
                mpesaReceiptNumber: cb.mpesaReceiptNumber,
                // Distinguishes a provider-confirmed receipt from
                // callback-supplied metadata (audit round 2 recommendation).
                mpesaReceiptProvenance: outcome.receiptProvenance,
                verifiedBy: (await this.clientFor(tenantId)) ? 'daraja_stk_query' : 'simulated',
              }
            : { providerRef: cb.checkoutRequestId, resultCode: cb.resultCode, resultDesc: cb.resultDesc },
      });
    }

    return { ResultCode: 0, ResultDesc: 'Accepted' };
  }

  /**
   * Reconciliation sweep: payments still `initiated` after 3 minutes are
   * queried at Daraja (live mode) and finalised from the query result.
   * In simulated mode the sweep only reports counts — test/demo flows drive
   * state through the callback endpoint itself.
   */
  async reconcile(tenantId: string, userId: string): Promise<{ mode: string; checked: number; completed: number; failed: number; stillPending: number }> {
    await this.assertMoneySafe(tenantId);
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
      if (!(await this.clientFor(tenantId))) {
        stillPending += 1;
        continue;
      }
      try {
        const query = await (await this.clientFor(tenantId))!.stkQuery(payment.providerRef);
        if (query.resultCode === '0') {
          const didComplete = await runAsTenant(this.db, tenantId, async (tx) => {
            const [fresh] = await tx
              .select({ status: paymentTransactions.status })
              .from(paymentTransactions)
              .where(eq(paymentTransactions.id, payment.id))
              .limit(1)
              .for('update');
            if (fresh?.status !== 'initiated' || !payment.donationId) return false;
            await this.completePayment(tx, tenantId, payment.id, payment.donationId, query.mpesaReceiptNumber, 'provider_query');
            return true;
          });
          if (didComplete) completed += 1;
        } else if (query.resultCode === '1032' || query.resultCode === '1037' || query.resultCode === '2001') {
          // Cancelled by user / timeout / insufficient funds → failed.
          const didFail = await runAsTenant(this.db, tenantId, async (tx) => {
            const [fresh] = await tx
              .select({ status: paymentTransactions.status })
              .from(paymentTransactions)
              .where(eq(paymentTransactions.id, payment.id))
              .limit(1)
              .for('update');
            if (fresh?.status !== 'initiated' || !payment.donationId) return false;
            await this.finalise(tx, payment.id, payment.donationId, 'failed', { reason: query.resultDesc });
            return true;
          });
          if (didFail) failed += 1;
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

    return { mode: await this.modeFor(tenantId), checked: stale.length, completed, failed, stillPending };
  }

  // ── Reversals (audit H2) ─────────────────────────────────────────────────

  /**
   * Request a FULL-amount reversal of a completed M-Pesa payment from the
   * finance back office. Idempotent: at most one active reversal per payment
   * (DB partial unique index → 409 on duplicates).
   *
   * Simulated mode completes immediately (contra ledger entry posted,
   * donation + payment marked `reversed`). Live mode asks Daraja to reverse
   * and completes when Safaricom's reversal RESULT callback confirms.
   */
  async requestReversal(tenantId: string, userId: string, paymentId: string, input: { reason: string }) {
    const payment = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({
          id: paymentTransactions.id,
          donationId: paymentTransactions.donationId,
          status: paymentTransactions.status,
          amount: paymentTransactions.amount,
          providerRef: paymentTransactions.providerRef,
          payload: paymentTransactions.payload,
        })
        .from(paymentTransactions)
        .where(and(eq(paymentTransactions.id, paymentId), eq(paymentTransactions.tenantId, tenantId)))
        .limit(1)
        // H12: serialise reversals against concurrent completion/reversal
        // attempts on the same payment.
        .for('update');
      return row;
    }, userId);
    if (!payment) throw new NotFoundException('Payment not found.');
    if (payment.status !== 'completed') {
      throw new ConflictException(`Only completed payments can be reversed (current status: ${payment.status}).`);
    }
    if (!payment.donationId) throw new ConflictException('Payment is not linked to a donation.');

    const payload = this.parsePayload(payment.payload);
    const mpesaReceipt = payload.mpesaReceiptNumber as string | undefined;
    const journalEntryId = payload.journalEntryId as string | undefined;
    if (!mpesaReceipt || !journalEntryId) {
      throw new BadRequestException(
        'This payment predates the ledger-link payload — post the mirror entry manually via the accounting module.',
      );
    }

    // One active reversal per payment (unique partial index).
    let reversalId: string;
    try {
      const created = await runAsTenant(this.db, tenantId, async (tx) => {
        const [row] = await tx
          .insert(paymentReversals)
          .values({
            tenantId,
            paymentId: payment.id,
            donationId: payment.donationId!,
            provider: 'mpesa',
            amount: payment.amount,
            providerTxnId: mpesaReceipt,
            reason: input.reason,
            status: 'requested',
          })
          .returning({ id: paymentReversals.id });
        return row;
      }, userId);
      reversalId = created.id;
    } catch {
      await this.audit.record({
        action: 'payments.mpesa.reversal_duplicate_rejected',
        tenantId,
        actorId: userId,
        resourceType: 'payment_reversal',
        resourceId: paymentId,
        metadata: { reason: input.reason },
      });
      throw new ConflictException('A reversal is already active for this payment.');
    }

    await this.audit.record({
      action: 'payments.mpesa.reversal_requested',
      tenantId,
      actorId: userId,
      resourceType: 'payment_reversal',
      resourceId: reversalId,
      metadata: { paymentId: payment.id, donationId: payment.donationId, amount: payment.amount, providerTxnId: mpesaReceipt, reason: input.reason, mode: await this.modeFor(tenantId) },
    });

    const reversalClient = await this.clientFor(tenantId);
    if (reversalClient) {
      // Live: ask Safaricom — passing the tenant so BOTH callback URLs are
      // tenant-scoped and match the API routes exactly. Safaricom's
      // synchronous acceptance carries the OriginatorConversationID, which
      // the RESULT callback must echo back before the ledger can move
      // (see handleReversalResult). A rejected request marks the reversal
      // `failed` so it can be re-requested.
      try {
        const request = await reversalClient.reverse({
          transactionId: mpesaReceipt,
          amountMinor: toMinorUnits(payment.amount),
          receiverShortcode: reversalClient.shortcode,
          remarks: input.reason,
          tenantId,
        });
        await runAsTenant(this.db, tenantId, async (tx) => {
          await tx
            .update(paymentReversals)
            .set({
              originatorConversationId: request.originatorConversationId ?? null,
              conversationId: request.conversationId ?? null,
            })
            .where(eq(paymentReversals.id, reversalId));
        }, userId);
      } catch (err) {
        await runAsTenant(this.db, tenantId, async (tx) => {
          await tx
            .update(paymentReversals)
            .set({ status: 'failed' })
            .where(eq(paymentReversals.id, reversalId));
        }, userId);
        await this.audit.record({
          action: 'payments.mpesa.reversal_request_failed',
          tenantId,
          actorId: userId,
          resourceType: 'payment_reversal',
          resourceId: reversalId,
          metadata: { paymentId: payment.id, error: (err as Error).message },
        });
        throw new ServiceUnavailableException(`Daraja rejected the reversal request: ${(err as Error).message}`);
      }
      return { reversalId, status: 'requested', mode: await this.modeFor(tenantId) };
    }

    // Simulated: no provider handshake — complete the reversal now.
    await this.completeReversal(tenantId, reversalId);
    return { reversalId, status: 'completed', mode: await this.modeFor(tenantId) };
  }

  /**
   * Safaricom reversal RESULT callback (live mode): completes the reversal
   * (contra ledger entry + donation/payment `reversed`) on ResultCode 0,
   * marks it failed otherwise.
   *
   * NOT PROOF BY ITSELF (audit round 2, H3): before any ledger entry moves,
   * the result must be bound to the reversal request WE actually made —
   * the OriginatorConversationID Safaricom generated when we called
   * reverse() and stored at request time. A forged success payload that
   * merely quotes the right TransactionID but cannot echo the provider's
   * conversation reference is logged and ignored; the reversal stays
   * `requested` and no financial record changes. (Simulated mode never
   * reaches this handler: it completes reversals directly, by construction.)
   */
  async handleReversalResult(tenantId: string, rawBody: unknown): Promise<{ ResultCode: number; ResultDesc: string }> {
    const result = (rawBody as { Result?: Record<string, unknown> })?.Result;
    const resultCode = Number(result?.ResultCode ?? 1);
    const resultDesc = String(result?.ResultDesc ?? '');
    const transactionId = typeof result?.TransactionID === 'string' ? result.TransactionID : undefined;
    const originatorConversationId =
      typeof result?.OriginatorConversationID === 'string' ? result.OriginatorConversationID : undefined;
    if (!transactionId) return { ResultCode: 0, ResultDesc: 'Accepted (unrecognised payload)' };

    const reversal = await runAsTenant(this.db, tenantId, async (tx) => {
      // Audit round 4 (reversal retry): a SECOND reversal attempt for the
      // same transaction creates its own `requested` row with the same
      // providerTxnId. Match the LIVE attempt first — the old failed row
      // must never swallow the new attempt's genuine result.
      const rows = await tx
        .select({
          id: paymentReversals.id,
          status: paymentReversals.status,
          originatorConversationId: paymentReversals.originatorConversationId,
        })
        .from(paymentReversals)
        .where(
          and(
            eq(paymentReversals.tenantId, tenantId),
            eq(paymentReversals.providerTxnId, transactionId),
          ),
        )
        .orderBy(sql`CASE ${paymentReversals.status} WHEN 'requested' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END`, paymentReversals.createdAt);
      return rows[0] ?? null;
    });
    if (!reversal) return { ResultCode: 0, ResultDesc: 'Accepted (unknown transaction)' };
    if (reversal.status === 'completed') return { ResultCode: 0, ResultDesc: 'Accepted (already completed)' };
    if (reversal.status === 'failed') return { ResultCode: 0, ResultDesc: 'Accepted (already failed)' };

    // Provider binding (fail closed): a reversal requested through Daraja
    // carries a stored OriginatorConversationID that the genuine result
    // echoes back. WITHOUT a stored conversation ID the result is
    // UNVERIFIABLE — it is held, never applied (audit round 4).
    if (!reversal.originatorConversationId || originatorConversationId !== reversal.originatorConversationId) {
      await this.audit.record({
        action: 'payments.mpesa.reversal_result_unverified',
        tenantId,
        resourceType: 'payment_reversal',
        resourceId: reversal.id,
        metadata: {
          transactionId,
          resultCode,
          resultDesc,
          reason: reversal.originatorConversationId ? 'originator_conversation_mismatch' : 'no_stored_conversation_binding',
          storedOriginatorConversationId: reversal.originatorConversationId,
        },
      });
      // Fail closed: nothing changes — the reversal stays `requested`.
      return { ResultCode: 0, ResultDesc: 'Accepted — held for verification' };
    }

    if (resultCode === 0) {
      await this.completeReversal(tenantId, reversal.id);
    } else {
      await runAsTenant(this.db, tenantId, async (tx) => {
        await tx
          .update(paymentReversals)
          .set({ status: 'failed' })
          .where(eq(paymentReversals.id, reversal.id));
      });
      await this.audit.record({
        action: 'payments.mpesa.reversal_result_failed',
        tenantId,
        resourceType: 'payment_reversal',
        resourceId: reversal.id,
        metadata: { transactionId, resultCode, resultDesc },
      });
    }
    return { ResultCode: 0, ResultDesc: 'Accepted' };
  }

  /** Safaricom queue-timeout callback for reversals: acknowledge and hold. */
  async handleReversalTimeout(tenantId: string, rawBody: unknown): Promise<{ ResultCode: number; ResultDesc: string }> {
    const result = (rawBody as { Result?: Record<string, unknown> })?.Result;
    await this.audit.record({
      action: 'payments.mpesa.reversal_timeout',
      tenantId,
      resourceType: 'payment_reversal',
      resourceId: typeof result?.TransactionID === 'string' ? result.TransactionID : 'unknown',
      metadata: { detail: JSON.stringify(rawBody).slice(0, 500) },
    });
    return { ResultCode: 0, ResultDesc: 'Accepted' };
  }

  /** Post the mirror journal entry and flip donation/payment to `reversed`. */
  private async completeReversal(tenantId: string, reversalId: string) {
    await runAsTenant(this.db, tenantId, async (tx) => {
      const [reversal] = await tx
        .select({
          id: paymentReversals.id,
          paymentId: paymentReversals.paymentId,
          donationId: paymentReversals.donationId,
          status: paymentReversals.status,
        })
        .from(paymentReversals)
        .where(eq(paymentReversals.id, reversalId))
        .limit(1);
      if (!reversal || reversal.status === 'completed' || !reversal.donationId) return;

      const [payment] = await tx
        .select({ payload: paymentTransactions.payload, status: paymentTransactions.status })
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, reversal.paymentId))
        .limit(1);
      const journalEntryId = payment ? (this.parsePayload(payment.payload).journalEntryId as string | undefined) : undefined;
      if (!journalEntryId) {
        throw new BadRequestException('Original journal entry link missing — post the mirror entry manually.');
      }

      // Append-only contra entry (posted entries are never edited).
      await reverseDonationLedger(tx, { tenantId, journalEntryId });

      await tx
        .update(paymentTransactions)
        .set({
          status: 'reversed',
          payload: JSON.stringify({
            ...this.parsePayload(payment?.payload),
            reversedAt: new Date().toISOString(),
            reversalId,
          }),
        })
        .where(eq(paymentTransactions.id, reversal.paymentId));
      await tx.update(donations).set({ status: 'reversed' }).where(eq(donations.id, reversal.donationId));
      await tx
        .update(paymentReversals)
        .set({ status: 'completed', completedAt: new Date() })
        .where(eq(paymentReversals.id, reversalId));
    });

    await this.audit.record({
      action: 'payments.mpesa.reversed',
      tenantId,
      resourceType: 'payment_reversal',
      resourceId: reversalId,
      metadata: {},
    });
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private parsePayload(raw: string | null): Record<string, unknown> {
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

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
    receiptProvenance: 'provider_query' | 'callback' | 'simulated' = 'provider_query',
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

    const ledger = await completeDonationLedger(tx, {
      tenantId,
      donationId: donation.id,
      fundId: fund.id,
      fundName: fund.name,
      fundAccountId: fund.accountId,
      amount: donation.amount,
      channel: donation.channel,
      donationDate: donation.donationDate,
    });

    // The ledger link is stored on the payment so a later reversal can post
    // its mirror entry without guesswork. Payload merges are done in JS and
    // written as one VALID JSON document — a text `||` concat would corrupt
    // it (the column is text, not jsonb).
    const [paymentRow] = await tx
      .select({ payload: paymentTransactions.payload })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, paymentId))
      .limit(1);
    const mergedPayload = JSON.stringify({
      ...this.parsePayload(paymentRow?.payload),
      mpesaReceiptNumber: mpesaReceiptNumber ?? null,
      // Preserve the distinction between a provider-confirmed receipt and
      // callback-supplied metadata (audit round 2 recommendation).
      mpesaReceiptProvenance: receiptProvenance,
      journalEntryId: ledger.journalEntryId,
      receiptId: ledger.receiptId,
      receiptNumber: ledger.receiptNumber,
      completedAt: new Date().toISOString(),
    });
    await tx
      .update(paymentTransactions)
      .set({ status: 'completed', payload: mergedPayload })
      .where(eq(paymentTransactions.id, paymentId));
    await tx.update(donations).set({ status: 'completed' }).where(eq(donations.id, donationId));

    return ledger;
  }

  /** Fail payment + donation (never touches the ledger — nothing was posted). */
  private async finalise(
    tx: DbOrTx,
    paymentId: string,
    donationId: string,
    status: 'failed',
    detail: Record<string, unknown>,
  ) {
    const [paymentRow] = await tx
      .select({ payload: paymentTransactions.payload })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, paymentId))
      .limit(1);
    await tx
      .update(paymentTransactions)
      .set({
        status,
        payload: JSON.stringify({
          ...this.parsePayload(paymentRow?.payload),
          failure: detail,
          failedAt: new Date().toISOString(),
        }),
      })
      .where(eq(paymentTransactions.id, paymentId));
    await tx.update(donations).set({ status: 'failed' }).where(eq(donations.id, donationId));
  }
}
