/**
 * Safaricom M-Pesa Daraja REST client.
 *
 * Live mode is used when MPESA_CONSUMER_KEY / MPESA_CONSUMER_SECRET /
 * MPESA_SHORTCODE / MPESA_PASSKEY are configured (production or Safaricom
 * sandbox credentials). Without credentials the platform runs in
 * `simulated` mode: the giving flow behaves identically (pending →
 * confirmed via callback) but no real money moves — suitable for
 * development, CI and demonstrations.
 *
 * Only Node's built-in `fetch` is used — no proprietary SDKs.
 */

export type MpesaEnvironment = 'sandbox' | 'production';

export interface DarajaConfig {
  environment: MpesaEnvironment;
  consumerKey: string;
  consumerSecret: string;
  /** Business short code (Till/shortcode) that receives the payment. */
  shortcode: string;
  /** Daraja passkey (Lipa na M-Pesa Online). */
  passkey: string;
  /** Public base URL Safaricom calls back into, e.g. https://api.church.example */
  callbackBaseUrl: string;
  /** Optional: initiator name + encoded security credential (reversals). */
  initiatorName?: string;
  securityCredential?: string;
}

export function loadDarajaConfig(): DarajaConfig | null {
  const consumerKey = process.env.MPESA_CONSUMER_KEY;
  const consumerSecret = process.env.MPESA_CONSUMER_SECRET;
  const shortcode = process.env.MPESA_SHORTCODE;
  const passkey = process.env.MPESA_PASSKEY;
  const callbackBaseUrl = process.env.MPESA_CALLBACK_BASE_URL;
  if (!consumerKey || !consumerSecret || !shortcode || !passkey || !callbackBaseUrl) {
    return null;
  }
  return {
    environment: process.env.MPESA_ENV === 'production' ? 'production' : 'sandbox',
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    callbackBaseUrl: callbackBaseUrl.replace(/\/+$/, ''),
    initiatorName: process.env.MPESA_INITIATOR_NAME,
    securityCredential: process.env.MPESA_SECURITY_CREDENTIAL,
  };
}

export interface StkPushResult {
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
}

export interface StkQueryResult {
  resultCode: string;
  resultDesc: string;
  /** Present when the query succeeds: the M-Pesa receipt number. */
  mpesaReceiptNumber?: string;
}

export class DarajaError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'DarajaError';
  }
}

/**
 * Test seam / future plug-in point: an optional client instance that
 * replaces the env-derived one (registered as `null` by FinanceModule;
 * integration tests override it to drive LIVE-mode verification paths).
 */
export const DARAJA_CLIENT_OVERRIDE = Symbol('DARAJA_CLIENT_OVERRIDE');

function baseUrl(env: MpesaEnvironment): string {
  return env === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
}

/** Normalise a Kenyan MSISDN to the 2547XXXXXXXX / 2541XXXXXXXX form Daraja requires. */
export function normaliseMsisdn(input: string): string {
  const digits = input.replace(/\D+/g, '');
  if (/^254(7|1)\d{8}$/.test(digits)) return digits;
  if (/^0(7|1)\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^(7|1)\d{8}$/.test(digits)) return `254${digits}`;
  throw new DarajaError(`Invalid Safaricom phone number: ${input}`);
}

/** yyyymmddHHmmss in East Africa Time (UTC+3), as Daraja expects. */
function darajaTimestamp(now = new Date()): string {
  const eat = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  return eat.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

export class DarajaClient {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: DarajaConfig) {}

  get isLive(): boolean {
    return true;
  }

  /** Shortcode that received the payments (reversal `ReceiverParty`). */
  get shortcode(): string {
    return this.config.shortcode;
  }

  private async request<T>(path: string, init: RequestInit & { auth?: 'bearer' | 'basic' }): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (init.auth === 'basic') {
      const basic = Buffer.from(`${this.config.consumerKey}:${this.config.consumerSecret}`).toString('base64');
      headers.Authorization = `Basic ${basic}`;
    } else if (init.auth === 'bearer') {
      headers.Authorization = `Bearer ${await this.accessToken()}`;
    }
    let response: Response;
    try {
      response = await fetch(`${baseUrl(this.config.environment)}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new DarajaError(`Daraja request failed: ${(err as Error).message}`);
    }
    const text = await response.text();
    let body: unknown = undefined;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }
    if (!response.ok) {
      const detail = (body as { errorMessage?: string; ResponseDescription?: string } | undefined) ?? undefined;
      throw new DarajaError(
        `Daraja ${path} returned ${response.status}: ${detail?.errorMessage ?? detail?.ResponseDescription ?? text.slice(0, 300)}`,
        response.status,
        body,
      );
    }
    return body as T;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const data = await this.request<{ access_token: string; expires_in: string }>(
      '/oauth/v1/generate?grant_type=client_credentials',
      { method: 'GET', auth: 'basic' },
    );
    this.token = { value: data.access_token, expiresAt: Date.now() + Number(data.expires_in ?? 3599) * 1000 };
    return this.token.value;
  }

  /** Lipa na M-Pesa Online (STK Push) — prompts the member's phone. */
  async stkPush(input: {
    amountMinor: number;
    phone: string;
    accountReference: string;
    description: string;
    tenantId: string;
  }): Promise<StkPushResult> {
    const timestamp = darajaTimestamp();
    const password = Buffer.from(`${this.config.shortcode}${this.config.passkey}${timestamp}`).toString('base64');
    const callbackUrl = `${this.config.callbackBaseUrl}/v1/payments/mpesa/callback/${input.tenantId}`;
    const data = await this.request<{
      MerchantRequestID: string;
      CheckoutRequestID: string;
      ResponseCode: string;
      ResponseDescription: string;
      CustomerMessage: string;
    }>('/mpesa/stkpush/v1/processrequest', {
      method: 'POST',
      auth: 'bearer',
      body: JSON.stringify({
        BusinessShortCode: this.config.shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: Math.round(input.amountMinor / 100),
        PartyA: normaliseMsisdn(input.phone),
        PartyB: this.config.shortcode,
        PhoneNumber: normaliseMsisdn(input.phone),
        CallBackURL: callbackUrl,
        AccountReference: input.accountReference.slice(0, 12),
        TransactionDesc: input.description.slice(0, 40),
      }),
    });
    if (data.ResponseCode !== '0') {
      throw new DarajaError(`STK push rejected: ${data.ResponseDescription}`);
    }
    return {
      merchantRequestId: data.MerchantRequestID,
      checkoutRequestId: data.CheckoutRequestID,
      customerMessage: data.CustomerMessage,
    };
  }

  /** Query the status of an STK push (used by reconciliation). */
  async stkQuery(checkoutRequestId: string): Promise<StkQueryResult> {
    const timestamp = darajaTimestamp();
    const password = Buffer.from(`${this.config.shortcode}${this.config.passkey}${timestamp}`).toString('base64');
    const data = await this.request<{
      ResponseCode: string;
      ResponseDescription: string;
      ResultCode: string;
      ResultDesc: string;
    }>('/mpesa/stkpushquery/v1/query', {
      method: 'POST',
      auth: 'bearer',
      body: JSON.stringify({
        BusinessShortCode: this.config.shortcode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
    });
    return {
      resultCode: data.ResultCode,
      resultDesc: data.ResultDesc ?? data.ResponseDescription,
      mpesaReceiptNumber: /MPESA/.test(data.ResultDesc ?? '')
        ? (data.ResultDesc.match(/([A-Z0-9]{10})/)?.[1] ?? undefined)
        : undefined,
    };
  }

  /**
   * Request a reversal. Requires the operator to have generated
   * MPESA_INITIATOR_NAME + MPESA_SECURITY_CREDENTIAL in the Daraja portal.
   */
  async reverse(input: { transactionId: string; amountMinor: number; receiverShortcode: string; remarks: string }): Promise<void> {
    if (!this.config.initiatorName || !this.config.securityCredential) {
      throw new DarajaError('Reversal credentials (MPESA_INITIATOR_NAME / MPESA_SECURITY_CREDENTIAL) are not configured.');
    }
    await this.request('/mpesa/reversal/v1/request', {
      method: 'POST',
      auth: 'bearer',
      body: JSON.stringify({
        Initiator: this.config.initiatorName,
        SecurityCredential: this.config.securityCredential,
        CommandID: 'TransactionReversal',
        TransactionID: input.transactionId,
        Amount: Math.round(input.amountMinor / 100),
        ReceiverParty: input.receiverShortcode,
        RecieverIdentifierType: '11',
        ResultURL: `${this.config.callbackBaseUrl}/v1/payments/mpesa/reversal-result`,
        QueueTimeoutURL: `${this.config.callbackBaseUrl}/v1/payments/mpesa/reversal-timeout`,
        Remarks: input.remarks.slice(0, 100),
        Occasion: 'Giving reversal',
      }),
    });
  }
}
