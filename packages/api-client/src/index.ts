/**
 * Typed API client shared by the web app and the mobile app.
 *
 * Transport is plain `fetch` (browser, React Native and Node all provide it),
 * so the client carries no runtime dependencies. Authentication uses either
 * cookies (web, same-origin) or bearer tokens (mobile, secure storage).
 */
import type {
  AuthSession,
  AuthTokens,
  LoginResult,
  MembershipInfo,
  MfaEnrollment,
  MfaLoginResult,
  MfaStatus,
  PaginatedResult,
  TenantSummary,
} from '@church-connect/types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  /** Base URL WITHOUT trailing slash, e.g. "/api/v1" or "https://api.example.com/v1". */
  baseUrl: string;
  /** Returns the current access token (bearer mode). */
  getAccessToken?: () => string | null | undefined;
  /** Called when the server issues new tokens (bearer mode). */
  onTokens?: (tokens: AuthTokens) => void;
  /** fetch implementation (defaults to global fetch). */
  fetchImpl?: typeof fetch;
  /** Extra headers applied to every request. */
  headers?: Record<string, string>;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  /** Set when the endpoint returns tokens that should be captured. */
  expectsTokens?: boolean;
}

export interface PublicTenantInfo {
  tenant: TenantSummary & { timezone: string; currency: string; country: string | null };
  branding: {
    logoUrl: string | null;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
  } | null;
  settings: Record<string, unknown>;
  branches: { id: string; name: string; location: string | null; isMain: boolean }[];
  services: {
    id: string;
    name: string;
    serviceType: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string | null;
    location: string | null;
    branchId: string | null;
    isActive: boolean;
  }[];
}

export function createApiClient(options: ApiClientOptions) {
  const { baseUrl, getAccessToken, onTokens, fetchImpl = fetch, headers } = options;

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const absolute = /^https?:\/\//.test(baseUrl);
    const url = absolute
      ? new URL(`${baseUrl}${path}`)
      : new URL(`${baseUrl}${path}`, 'http://local.invalid');
    if (opts.query) {
      for (const [key, value] of Object.entries(opts.query)) {
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
      }
    }
    // Absolute base (server-side / native) keeps the full URL; relative base
    // (browser, same-origin) uses path + query only.
    const finalUrl = absolute ? url.toString() : url.pathname + url.search;

    const init: RequestInit = {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
        ...(opts.body !== undefined ? {} : {}),
      },
      credentials: 'include',
    };
    const token = getAccessToken?.();
    if (token) init.headers = { ...init.headers, Authorization: `Bearer ${token}` };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

    const response = await fetchImpl(finalUrl, init);
    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};

    if (!response.ok) {
      const err = (payload as { error?: { code?: string; message?: string; details?: unknown } })
        .error;
      throw new ApiError(
        response.status,
        err?.code ?? 'UNKNOWN',
        err?.message ?? `Request failed (${response.status})`,
        err?.details,
      );
    }
    if (opts.expectsTokens && payload.tokens) {
      onTokens?.(payload.tokens as AuthTokens);
    }
    return payload as T;
  }

  return {
    request,

    automations: {
      listRules: () =>
        request<{
          items: {
            id: string; name: string; trigger: string; params: Record<string, unknown>;
            recipients: string; title: string; body: string; enabled: boolean;
            lastRunAt: string | null; notificationsCreated: number; createdAt: string;
          }[];
        }>('/automations/rules'),
      createRule: (input: { name: string; trigger: string; params?: Record<string, unknown>; recipients?: string; title: string; body: string; enabled?: boolean }) =>
        request<{ id: string }>('/automations/rules', { method: 'POST', body: input }),
      updateRule: (id: string, patch: { name?: string; title?: string; body?: string; recipients?: string; params?: Record<string, unknown>; enabled?: boolean }) =>
        request<{ id: string }>(`/automations/rules/${id}`, { method: 'PATCH', body: patch }),
      deleteRule: (id: string) =>
        request<{ ok: true }>(`/automations/rules/${id}`, { method: 'DELETE' }),
    },

    insights: {
      branches: () =>
        request<{
          items: { id: string; name: string; isMain: boolean; members: number; newMembers30d: number; attendance8w: number; giving30d: number }[];
          currency: string;
        }>('/analytics/branches'),
      ask: (question: string) =>
        request<{ answer: string; intent: string; permission: string | null; denied: boolean; data?: Record<string, unknown> }>(
          '/assistant/ask',
          { method: 'POST', body: { question } },
        ),
    },

    auth: {
      /**
       * Audit round 3, H6: registration no longer returns tokens — the
       * account starts unverified. Dev/demo responses include the
       * verification token; production delivers it by email only.
       */
      register: (input: { email: string; password: string; firstName: string; lastName: string; phone?: string }) =>
        request<{
          user: AuthSession['user'];
          verification: { required: true; token?: string; expiresAt: string };
        }>('/auth/register', {
          method: 'POST',
          body: input,
        }),
      verifyEmail: (token: string) =>
        request<{ ok: true }>('/auth/verify-email', {
          method: 'POST',
          body: { token },
        }),
      forgotPassword: (email: string) =>
        request<{ ok: true }>('/auth/forgot-password', {
          method: 'POST',
          body: { email },
        }),
      resetPassword: (input: { token: string; newPassword: string }) =>
        request<{ ok: true }>('/auth/reset-password', {
          method: 'POST',
          body: input,
        }),
      changePassword: (input: { currentPassword: string; newPassword: string }) =>
        request<{ ok: true }>('/auth/change-password', {
          method: 'POST',
          body: input,
        }),
      login: (input: { email: string; password: string }) =>
        request<LoginResult>('/auth/login', {
          method: 'POST',
          body: input,
          // No-op when the response is an MFA challenge (no tokens key).
          expectsTokens: true,
        }),
      /** Exchanges the login() MFA challenge for a session (tokens are captured on success). */
      mfaVerify: (input: { mfaToken: string; code: string }) =>
        request<MfaLoginResult>('/auth/mfa/verify', {
          method: 'POST',
          body: input,
          expectsTokens: true,
        }),
      mfaStatus: () => request<MfaStatus>('/auth/mfa/status'),
      mfaEnroll: () => request<MfaEnrollment>('/auth/mfa/enroll', { method: 'POST' }),
      mfaActivate: (input: { code: string }) =>
        request<{ backupCodes: string[] }>('/auth/mfa/activate', { method: 'POST', body: input }),
      mfaDisable: (input: { password: string; code: string }) =>
        request<{ ok: true }>('/auth/mfa/disable', { method: 'POST', body: input }),
      mfaRegenerateBackupCodes: (input: { password: string }) =>
        request<{ backupCodes: string[] }>('/auth/mfa/backup-codes', { method: 'POST', body: input }),
      selectTenant: (input: { tenantId: string }) =>
        request<{ session: AuthSession; tokens: AuthTokens }>('/auth/select-tenant', {
          method: 'POST',
          body: input,
          expectsTokens: true,
        }),
      refresh: (refreshToken?: string) =>
        request<{ user: AuthSession['user']; membership: MembershipInfo | null; memberships: MembershipInfo[]; tokens: AuthTokens }>('/auth/refresh', {
          method: 'POST',
          body: { refreshToken },
          expectsTokens: true,
        }),
      logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
      me: () => request<AuthSession>('/auth/me'),
    },

    public: {
      tenants: () => request<{ items: TenantSummary[] }>('/public/tenants'),
      tenant: (slug: string) => request<PublicTenantInfo>(`/public/tenant/${slug}`),
      tenantSermons: (slug: string) =>
        request<{
          items: {
            id: string;
            title: string;
            description: string | null;
            scriptureRef: string | null;
            preachedAt: string;
            durationSeconds: number | null;
            speakerName: string | null;
            audioUrl: string | null;
          }[];
        }>(`/public/tenant/${slug}/sermons`),
      tenantMinistries: (slug: string) =>
        request<{
          items: { id: string; name: string; description: string | null; category: string | null }[];
        }>(`/public/tenant/${slug}/ministries`),
      registerVisitor: (slug: string, body: { fullName: string; phone?: string; email?: string; note?: string }) =>
        request<{ reference: string }>(`/public/tenant/${slug}/visitor-registration`, {
          method: 'POST',
          body,
        }),
      submitPrayerRequest: (slug: string, body: { title?: string; content: string; isAnonymous?: boolean }) =>
        request<{ reference: string }>(`/public/tenant/${slug}/prayer-requests`, {
          method: 'POST',
          body,
        }),
      tenantEvents: (slug: string) =>
        request<{
          items: {
            id: string;
            title: string;
            description: string | null;
            category: string;
            startsAt: string;
            endsAt: string | null;
            location: string | null;
          }[];
        }>(`/public/tenant/${slug}/events`),
    },

    members: {
      list: (query?: {
        q?: string;
        status?: string;
        branchId?: string;
        page?: number;
        pageSize?: number;
      }) =>
        request<
          PaginatedResult<{
            id: string;
            membershipNumber: string;
            firstName: string;
            lastName: string;
            status: string;
            phone: string | null;
            email: string | null;
            joinedAt: string | null;
            photoUrl: string | null;
            branchId: string | null;
            branchName: string | null;
          }>
        >('/members', { query }),
      detail: (id: string) => request<Record<string, unknown>>(`/members/${id}`),
      create: (body: Record<string, unknown>) =>
        request<{ id: string; membershipNumber: string }>('/members', { method: 'POST', body }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/members/${id}`, { method: 'PATCH', body }),
      archive: (id: string) =>
        request<{ id: string; status: string }>(`/members/${id}`, { method: 'DELETE' }),
    },

    families: {
      list: (query?: { page?: number; pageSize?: number }) =>
        request<PaginatedResult<{ id: string; familyName: string; notes: string | null }>>('/families', { query }),
      detail: (id: string) => request<Record<string, unknown>>(`/families/${id}`),
      create: (body: { familyName: string; notes?: string }) =>
        request<{ id: string }>('/families', { method: 'POST', body }),
      update: (id: string, body: { familyName?: string; notes?: string }) =>
        request<{ id: string }>(`/families/${id}`, { method: 'PATCH', body }),
      remove: (id: string) =>
        request<{ ok: true }>(`/families/${id}`, { method: 'DELETE' }),
      addMember: (id: string, body: { memberId: string; relationship: string; isPrimary: boolean }) =>
        request<{ id: string }>(`/families/${id}/members`, { method: 'POST', body }),
      removeMember: (id: string, memberId: string) =>
        request<{ ok: true }>(`/families/${id}/members/${memberId}`, { method: 'DELETE' }),
    },

    visitors: {
      list: (query?: { page?: number; pageSize?: number }) =>
        request<
          PaginatedResult<{
            memberId: string;
            firstName: string;
            lastName: string;
            phone: string | null;
            email: string | null;
            status: string;
            lastVisit: string | null;
            visitCount: number;
            pendingFollowup: number;
          }>
        >('/visitors', { query }),
      recordVisit: (body: Record<string, unknown>) =>
        request<{ visitor: { id: string }; followup: { id: string } }>('/visitors', { method: 'POST', body }),
      followups: (status?: string) =>
        request<
          PaginatedResult<{
            id: string;
            status: string;
            dueAt: string | null;
            notes: string | null;
            completedAt: string | null;
            visitorFirstName: string;
            visitorLastName: string;
            visitorPhone: string | null;
            visitorMemberId: string;
          }>
        >('/visitors/followups', { query: { status } }),
      completeFollowup: (id: string, notes?: string) =>
        request<{ id: string; status: string }>(`/visitors/followups/${id}/complete`, {
          method: 'PATCH',
          body: { notes },
        }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/visitors/${id}`, { method: 'PATCH', body }),
      convert: (id: string) =>
        request<{ id: string; status: string }>(`/visitors/${id}/convert`, { method: 'POST' }),
      deleteFollowup: (id: string) =>
        request<{ ok: true }>(`/visitors/followups/${id}`, { method: 'DELETE' }),
      services: () =>
        request<{ items: { id: string; name: string }[] }>('/visitors/services'),
    },

    attendance: {
      services: () =>
        request<{ items: { id: string; name: string; dayOfWeek: number; startTime: string; branchName: string | null }[] }>(
          '/attendance/services',
        ),
      sessions: (query?: { serviceId?: string; from?: string }) =>
        request<{
          items: {
            id: string;
            sessionDate: string;
            status: string;
            serviceName: string;
            serviceId: string;
            recordedCount: number;
            headcountTotal: number;
          }[];
        }>('/attendance/sessions', { query }),
      sessionDetail: (id: string) =>
        request<{
          id: string;
          sessionDate: string;
          status: string;
          serviceName: string;
          serviceId: string;
          roster: { id: string; firstName: string; lastName: string; membershipNumber: string; status: string; present: boolean }[];
          headcounts: { category: string; count: number }[];
        }>(`/attendance/sessions/${id}`),
      createSession: (body: { serviceId: string; sessionDate: string }) =>
        request<{ id: string }>('/attendance/sessions', { method: 'POST', body }),
      submit: (id: string, body: { memberIds: string[]; headcounts: { category: string; count: number }[] }) =>
        request<{ sessionId: string; recorded: number }>(`/attendance/sessions/${id}/submit`, {
          method: 'POST',
          body,
        }),
      deleteSession: (id: string) =>
        request<{ ok: true }>(`/attendance/sessions/${id}`, { method: 'DELETE' }),
      trends: () =>
        request<{ services: { name: string; sessions: { sessionDate: string; total: number }[] }[] }>('/attendance/trends'),
    },

    ministries: {
      list: () =>
        request<{
          items: {
            id: string;
            name: string;
            description: string | null;
            category: string | null;
            isActive: boolean;
            leaderName: string | null;
            memberCount: number;
          }[];
        }>('/ministries'),
      detail: (id: string) => request<Record<string, unknown>>(`/ministries/${id}`),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/ministries', { method: 'POST', body }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/ministries/${id}`, { method: 'PATCH', body }),
      remove: (id: string) =>
        request<{ ok: true }>(`/ministries/${id}`, { method: 'DELETE' }),
      addMember: (id: string, memberId: string) =>
        request<unknown>(`/ministries/${id}/members`, { method: 'POST', body: { memberId } }),
      removeMember: (id: string, memberId: string) =>
        request<{ ok: true }>(`/ministries/${id}/members/${memberId}`, { method: 'DELETE' }),
      searchMembers: (q: string) =>
        request<{ items: { id: string; firstName: string; lastName: string; membershipNumber: string }[] }>(
          '/ministries/members/search',
          { query: { q } },
        ),
    },

    groups: {
      list: () =>
        request<{
          items: {
            id: string;
            name: string;
            description: string | null;
            meetingDay: number | null;
            meetingTime: string | null;
            location: string | null;
            isActive: boolean;
            leaderName: string | null;
            memberCount: number;
          }[];
        }>('/groups'),
      detail: (id: string) => request<Record<string, unknown>>(`/groups/${id}`),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/groups', { method: 'POST', body }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/groups/${id}`, { method: 'PATCH', body }),
      remove: (id: string) =>
        request<{ ok: true }>(`/groups/${id}`, { method: 'DELETE' }),
      addMember: (id: string, memberId: string) =>
        request<unknown>(`/groups/${id}/members`, { method: 'POST', body: { memberId } }),
      removeMember: (id: string, memberId: string) =>
        request<{ ok: true }>(`/groups/${id}/members/${memberId}`, { method: 'DELETE' }),
    },

    events: {
      list: (scope?: string) =>
        request<{
          items: {
            id: string;
            title: string;
            description: string | null;
            category: string;
            startsAt: string;
            endsAt: string | null;
            location: string | null;
            status: string;
            isPublic: boolean;
            capacity: number | null;
            registrationCount: number;
          }[];
        }>('/events', { query: { scope } }),
      detail: (id: string) => request<Record<string, unknown>>(`/events/${id}`),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/events', { method: 'POST', body }),
      updateStatus: (id: string, status: string) =>
        request<{ id: string }>(`/events/${id}`, { method: 'PATCH', body: { status } }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/events/${id}`, { method: 'PATCH', body }),
      remove: (id: string) =>
        request<{ ok: true }>(`/events/${id}`, { method: 'DELETE' }),
      register: (id: string, memberId: string) =>
        request<unknown>(`/events/${id}/register`, { method: 'POST', body: { memberId } }),
      unregister: (id: string, memberId: string) =>
        request<{ ok: true }>(`/events/${id}/registrations/${memberId}`, { method: 'DELETE' }),
    },

    volunteers: {
      list: () =>
        request<{
          items: {
            id: string;
            memberId: string;
            firstName: string;
            lastName: string;
            phone: string | null;
            status: string;
            skills: string[] | null;
            joinedAt: string | null;
          }[];
        }>('/volunteers'),
      create: (body: { memberId: string; ministryId?: string; skills?: string[] }) =>
        request<{ id?: string }>('/volunteers', { method: 'POST', body }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/volunteers/${id}`, { method: 'PATCH', body }),
      remove: (id: string) =>
        request<{ ok: true }>(`/volunteers/${id}`, { method: 'DELETE' }),
      shifts: (scope?: 'upcoming' | 'past') =>
        request<{
          items: {
            id: string;
            eventId: string;
            eventTitle: string | null;
            name: string;
            startsAt: string;
            endsAt: string | null;
            capacity: number | null;
            assigned: number;
            assignedVolunteers: string | null;
          }[];
        }>('/volunteers/shifts', { query: { scope } }),
      createShift: (body: { eventId: string; name: string; startsAt: string; endsAt?: string; capacity?: number }) =>
        request<{ id: string }>('/volunteers/shifts', { method: 'POST', body }),
      deleteShift: (id: string) =>
        request<{ ok: true }>(`/volunteers/shifts/${id}`, { method: 'DELETE' }),
      assignShift: (shiftId: string, volunteerId: string) =>
        request<{ id?: string; ok?: boolean }>(`/volunteers/shifts/${shiftId}/assign`, {
          method: 'POST',
          body: { volunteerId },
        }),
      deleteAssignment: (id: string) =>
        request<{ ok: true }>(`/volunteers/assignments/${id}`, { method: 'DELETE' }),
    },

    giving: {
      summary: () =>
        request<{
          monthTotal: string;
          yearTotal: string;
          donationCount: number;
          openPledges: number;
          byFund: { fundId: string; fundName: string; monthTotal: string; yearTotal: string }[];
          recent: {
            id: string;
            amount: string;
            channel: string;
            donationDate: string;
            donorFirstName: string | null;
            donorLastName: string | null;
            fundName: string;
          }[];
        }>('/giving/summary'),
      funds: () =>
        request<{
          items: {
            id: string;
            name: string;
            description: string | null;
            isRestricted: boolean;
            isActive: boolean;
            accountCode: string | null;
            total: string;
          }[];
        }>('/giving/funds'),
      donations: (query?: { fundId?: string; from?: string; to?: string; page?: number; pageSize?: number }) =>
        request<
          PaginatedResult<{
            id: string;
            amount: string;
            currency: string;
            channel: string;
            donationDate: string;
            status: string;
            donorFirstName: string | null;
            donorLastName: string | null;
            fundName: string;
            receiptNumber: string | null;
          }>
        >('/giving/donations', { query }),
      recordDonation: (body: Record<string, unknown>) =>
        request<{ donation: { id: string }; receipt: { receiptNumber: string }; journalEntryId: string }>(
          '/giving/donations',
          { method: 'POST', body },
        ),
      reverseDonation: (id: string, reason: string) =>
        request<{ donation: { id: string; status: string }; reversalJournalId: string | null }>(
          `/giving/donations/${id}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      updateFund: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/giving/funds/${id}`, { method: 'PATCH', body }),
      pledges: () =>
        request<{
          items: {
            id: string;
            amount: string;
            fulfilledAmount: string;
            dueDate: string | null;
            status: string;
            memberFirstName: string;
            memberLastName: string;
            fundName: string;
          }[];
        }>('/giving/pledges'),
      createPledge: (body: Record<string, unknown>) =>
        request<{ id: string }>('/giving/pledges', { method: 'POST', body }),
      updatePledge: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/giving/pledges/${id}`, { method: 'PATCH', body }),
      deletePledge: (id: string) =>
        request<{ ok: true }>(`/giving/pledges/${id}`, { method: 'DELETE' }),
    },

    accounting: {
      accounts: () =>
        request<{
          items: {
            id: string;
            code: string;
            name: string;
            type: string;
            isActive: boolean;
            balance: string;
          }[];
        }>('/accounting/accounts'),
      updateAccount: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/accounting/accounts/${id}`, { method: 'PATCH', body }),
      trialBalance: () =>
        request<{
          accounts: { accountId: string; code: string; name: string; type: string; debit: string; credit: string }[];
          totalDebit: string;
          totalCredit: string;
          balanced: boolean;
        }>('/accounting/trial-balance'),
      journal: (page?: number) =>
        request<
          PaginatedResult<{
            id: string;
            entryDate: string;
            reference: string | null;
            description: string;
            status: string;
            reversedEntryId: string | null;
            amount: string;
          }>
        >('/accounting/journal', { query: { page } }),
      journalDetail: (id: string) =>
        request<{
          id: string;
          entryDate: string;
          reference: string | null;
          description: string;
          status: string;
          lines: { id: string; debit: string; credit: string; memo: string | null; accountCode: string; accountName: string }[];
        }>(`/accounting/journal/${id}`),
      postEntry: (id: string) => request<{ id: string; status: string }>(`/accounting/journal/${id}/post`, { method: 'POST' }),
      reverseEntry: (id: string) => request<{ id: string; status: string }>(`/accounting/journal/${id}/reverse`, { method: 'POST' }),
      deleteDraftEntry: (id: string) => request<{ ok: true }>(`/accounting/journal/${id}`, { method: 'DELETE' }),
      expenses: (status?: string) =>
        request<{
          items: {
            id: string;
            title: string;
            amount: string;
            category: string;
            status: string;
            submittedAt: string;
            decidedAt: string | null;
            requesterFirstName: string | null;
            requesterLastName: string | null;
          }[];
        }>('/accounting/expenses', { query: { status } }),
      createExpense: (body: Record<string, unknown>) =>
        request<{ id: string }>('/accounting/expenses', { method: 'POST', body }),
      updateExpense: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/accounting/expenses/${id}`, { method: 'PATCH', body }),
      deleteExpense: (id: string) =>
        request<{ ok: true }>(`/accounting/expenses/${id}`, { method: 'DELETE' }),
      decideExpense: (id: string, decision: 'approved' | 'rejected' | 'paid') =>
        request<{ id: string; status: string }>(`/accounting/expenses/${id}/decision`, {
          method: 'PATCH',
          body: { decision },
        }),
      bank: () =>
        request<{
          accounts: {
            id: string;
            name: string;
            bankName: string | null;
            accountMask: string | null;
            currency: string;
            inflow: string;
            outflow: string;
          }[];
          unreconciledCount: number;
          recentTransactions: {
            id: string;
            bankAccountId: string;
            transactionDate: string;
            direction: string;
            amount: string;
            reference: string | null;
            reconciled: boolean;
          }[];
        }>('/accounting/bank'),
      reconcile: (id: string, reconciled: boolean) =>
        request<{ id: string; reconciled: boolean }>(`/accounting/bank/transactions/${id}/reconcile`, {
          method: 'PATCH',
          body: { reconciled },
        }),
      updateBankTransaction: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/accounting/bank/transactions/${id}`, { method: 'PATCH', body }),
      deleteBankTransaction: (id: string) =>
        request<{ ok: true }>(`/accounting/bank/transactions/${id}`, { method: 'DELETE' }),
    },

    prayer: {
      list: (query?: { status?: string; visibility?: string }) =>
        request<{
          items: {
            id: string;
            title: string;
            content: string;
            visibility: string;
            isAnonymous: boolean;
            status: string;
            prayedForCount: number;
            createdAt: string;
            submitterFirstName: string | null;
            submitterLastName: string | null;
          }[];
        }>('/prayer', { query }),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/prayer', { method: 'POST', body }),
      update: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/prayer/${id}`, { method: 'PATCH', body }),
    },

    pastoral: {
      cases: (status?: string) =>
        request<{
          items: {
            id: string;
            title: string;
            category: string;
            status: string;
            summary: string | null;
            openedAt: string;
            closedAt: string | null;
            memberFirstName: string;
            memberLastName: string;
            pastorFirstName: string | null;
            pastorLastName: string | null;
            noteCount: number;
          }[];
        }>('/pastoral/cases', { query: { status } }),
      caseDetail: (id: string) =>
        request<{
          id: string;
          title: string;
          category: string;
          status: string;
          summary: string | null;
          openedAt: string;
          memberFirstName: string;
          memberLastName: string;
          notes: { id: string; createdAt: string; author: string; content: string }[];
          visits: { id: string; visitType: string; scheduledAt: string; completedAt: string | null; notes: string | null }[];
        }>(`/pastoral/cases/${id}`),
      createCase: (body: Record<string, unknown>) =>
        request<{ id: string }>('/pastoral/cases', { method: 'POST', body }),
      updateCase: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/pastoral/cases/${id}`, { method: 'PATCH', body }),
      addNote: (id: string, content: string) =>
        request<{ id: string }>(`/pastoral/cases/${id}/notes`, { method: 'POST', body: { content } }),
      visits: () =>
        request<{
          items: {
            id: string;
            visitType: string;
            scheduledAt: string;
            completedAt: string | null;
            notes: string | null;
            memberFirstName: string;
            memberLastName: string;
          }[];
        }>('/pastoral/visits'),
      scheduleVisit: (body: Record<string, unknown>) =>
        request<{ id: string }>('/pastoral/visits', { method: 'POST', body }),
      completeVisit: (id: string, notes?: string) =>
        request<{ id: string }>(`/pastoral/visits/${id}/complete`, { method: 'PATCH', body: { notes } }),
    },

    welfare: {
      list: (status?: string) =>
        request<{
          items: {
            id: string;
            caseType: string;
            status: string;
            description: string | null;
            requestedAmount: string | null;
            openedAt: string;
            memberFirstName: string;
            memberLastName: string;
            needsLevel: string | null;
            disbursedTotal: string;
          }[];
        }>('/welfare', { query: { status } }),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/welfare', { method: 'POST', body }),
      assess: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/welfare/${id}/assessments`, { method: 'POST', body }),
      disburse: (id: string, body: Record<string, unknown>) =>
        request<{ id: string }>(`/welfare/${id}/disbursements`, { method: 'POST', body }),
    },

    childrenRegistry: {
      list: () =>
        request<{
          items: {
            id: string;
            firstName: string;
            lastName: string;
            dateOfBirth: string | null;
            notes: string | null;
            classroomName: string | null;
            guardianName: string | null;
            mediaConsent: string | null;
          }[];
        }>('/children'),
      detail: (id: string) => request<Record<string, unknown>>(`/children/${id}`),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/children', { method: 'POST', body }),
      classrooms: () =>
        request<{ items: { id: string; name: string; ageRange: string | null; capacity: number | null; enrolled: number }[] }>(
          '/children/classrooms',
        ),
      checkins: () =>
        request<{
          items: {
            id: string;
            checkedInAt: string;
            checkedOutAt: string | null;
            releasedTo: string | null;
            releaseVerification: string | null;
            codeIssued: boolean;
            childFirstName: string;
            childLastName: string;
            classroomName: string | null;
          }[];
        }>('/children/checkins'),
      /** Returns the guardian's one-time pickup code exactly once. */
      checkin: (body: { childId: string; classroomId?: string }) =>
        request<{ id: string; pickupCode: string; pickupCodeExpiresAt: string }>('/children/checkins', {
          method: 'POST',
          body,
        }),
      /** Secure checkout: possession of the one-time code is the authorization. */
      checkout: (id: string, body: { pickupCode: string; collectedByName?: string }) =>
        request<{ id: string }>(`/children/checkins/${id}/checkout`, { method: 'PATCH', body }),
      incidents: () =>
        request<{
          items: {
            id: string;
            severity: string;
            status: string;
            occurredAt: string | null;
            createdAt: string;
            child: string | null;
            reporter: string | null;
            description: string;
          }[];
        }>('/children/safeguarding/incidents'),
      createIncident: (body: Record<string, unknown>) =>
        request<{ id: string }>('/children/safeguarding/incidents', { method: 'POST', body }),
    },

    sermons: {
      list: (status?: string) =>
        request<{
          items: {
            id: string;
            title: string;
            description: string | null;
            scriptureRef: string | null;
            preachedAt: string;
            status: string;
            publishedAt: string | null;
            durationSeconds: number | null;
            seriesTitle: string | null;
            speakerName: string | null;
            hasAudio: boolean;
          }[];
        }>('/sermons', { query: { status } }),
      series: () =>
        request<{ items: { id: string; title: string; description: string | null; sermonCount: number }[] }>(
          '/sermons/series',
        ),
      create: (body: Record<string, unknown>) => request<{ id: string }>('/sermons', { method: 'POST', body }),
      publish: (id: string) => request<{ id: string; status: string }>(`/sermons/${id}/publish`, { method: 'POST' }),
    },

    discipleship: {
      plans: () =>
        request<{
          items: { id: string; title: string; description: string | null; durationDays: number; participants: number }[];
        }>('/discipleship/plans'),
      courses: () =>
        request<{
          items: { id: string; title: string; description: string | null; status: string; lessonCount: number; enrolledCount: number }[];
        }>('/discipleship/courses'),
      courseDetail: (id: string) => request<Record<string, unknown>>(`/discipleship/courses/${id}`),
    },

    comms: {
      announcements: () =>
        request<{
          items: { id: string; title: string; body: string; audience: string; publishedAt: string }[];
        }>('/comms/announcements'),
      createAnnouncement: (body: Record<string, unknown>) =>
        request<{ id: string }>('/comms/announcements', { method: 'POST', body }),
      campaigns: () =>
        request<{
          items: {
            id: string;
            channel: string;
            title: string;
            body: string;
            status: string;
            recipientCount: number;
            sentCount: number;
            createdAt: string;
            sentAt: string | null;
          }[];
        }>('/comms/campaigns'),
      createCampaign: (body: Record<string, unknown>) =>
        request<{ id: string; status: string }>('/comms/campaigns', { method: 'POST', body }),
      notifications: (memberId?: string) =>
        request<{
          items: { id: string; type: string; title: string; body: string | null; readAt: string | null; createdAt: string }[];
        }>('/comms/notifications', { query: { memberId } }),
      markRead: (id: string) =>
        request<{ id: string }>(`/comms/notifications/${id}/read`, { method: 'PATCH' }),
      jobStats: () => request<{ queued: number; processing: number; failed: number }>('/comms/jobs'),
    },

    worship: {
      songs: () =>
        request<{
          items: {
            id: string;
            title: string;
            author: string | null;
            theme: string | null;
            usualKey: string | null;
            lastUsedAt: string | null;
            timesUsed: number;
          }[];
        }>('/worship/songs'),
      createSong: (body: Record<string, unknown>) =>
        request<{ id: string }>('/worship/songs', { method: 'POST', body }),
      plans: (status?: string) =>
        request<{
          items: {
            id: string;
            title: string;
            planDate: string;
            status: string;
            notes: string | null;
            branchName: string | null;
            serviceName: string | null;
            songCount: number;
            teamCount: number;
          }[];
        }>('/worship/plans', { query: { status } }),
      planDetail: (id: string) =>
        request<{
          id: string;
          title: string;
          planDate: string;
          status: string;
          notes: string | null;
          branchName: string | null;
          serviceName: string | null;
          songs: { id: string; position: number; songKey: string | null; notes: string | null; songId: string; title: string; author: string | null; usualKey: string | null }[];
          team: { id: string; role: string; notes: string | null; memberId: string; memberName: string }[];
        }>(`/worship/plans/${id}`),
      createPlan: (body: Record<string, unknown>) =>
        request<{ id: string }>('/worship/plans', { method: 'POST', body }),
      addSongToPlan: (planId: string, body: { songId: string; songKey?: string; notes?: string }) =>
        request<{ id: string }>(`/worship/plans/${planId}/songs`, { method: 'POST', body }),
      assignTeamMember: (planId: string, body: { memberId: string; role: string; notes?: string }) =>
        request<{ id: string }>(`/worship/plans/${planId}/team`, { method: 'POST', body }),
      updatePlanStatus: (planId: string, status: 'draft' | 'ready' | 'completed') =>
        request<{ id: string; status: string }>(`/worship/plans/${planId}/status`, {
          method: 'PATCH',
          body: { status },
        }),
    },

    me: {
      profile: () =>
        request<{
          id: string;
          membershipNumber: string;
          firstName: string;
          lastName: string;
          phone: string | null;
          email: string | null;
          status: string;
          joinedAt: string | null;
        }>('/me'),
      summary: () =>
        request<{
          announcements: { id: string; title: string; body: string; publishedAt: string | null }[];
          events: { id: string; title: string; startsAt: string; location: string | null; category: string }[];
          nextService: { name: string; when: string } | null;
          unreadNotifications: number;
        }>('/me/summary'),
      notifications: () =>
        request<{
          items: { id: string; type: string; title: string; body: string | null; readAt: string | null; createdAt: string }[];
        }>('/me/notifications'),
      markNotificationRead: (id: string) =>
        request<{ id: string; readAt: string }>(`/me/notifications/${id}/read`, { method: 'PATCH' }),
      /** Push token registry (idempotent per token; own devices only). */
      registerDevice: (input: { token: string; platform: 'ios' | 'android' | 'web'; appVersion?: string }) =>
        request<{ id: string; platform: string; token: string; appVersion: string | null; createdAt: string }>('/me/devices', {
          method: 'POST',
          body: input,
        }),
      myDevices: () =>
        request<{
          items: { id: string; platform: string; token: string; appVersion: string | null; createdAt: string }[];
        }>('/me/devices'),
      removeDevice: (id: string) =>
        request<{ ok: true }>(`/me/devices/${id}`, { method: 'DELETE' }),
      myPrayer: () =>
        request<{
          items: {
            id: string;
            title: string;
            content: string;
            status: string;
            prayedForCount: number;
            createdAt: string;
          }[];
        }>('/me/prayer'),
      createPrayer: (body: { title?: string; content: string; isAnonymous?: boolean }) =>
        request<{ id: string }>('/me/prayer', { method: 'POST', body }),
      myGiving: () =>
        request<{
          funds: { id: string; name: string; description: string | null }[];
          donations: {
            id: string;
            amount: string;
            currency: string;
            channel: string;
            donationDate: string;
            status: string;
            fundName: string | null;
            receiptNumber: string | null;
          }[];
          yearTotal: string;
        }>('/me/giving'),
      /**
       * Give via M-Pesa (STK push). Returns a PENDING payment — the gift is
       * only completed (receipted + posted to the ledger) when Safaricom's
       * callback confirms. Poll `paymentStatus` until terminal.
       */
      give: (body: { fundId: string; amount: string; phone: string; notes?: string }) =>
        request<{
          donationId: string;
          paymentId: string;
          providerRef: string;
          status: 'initiated';
          mode: 'live' | 'simulated';
          customerMessage: string;
        }>('/me/giving', {
          method: 'POST',
          body,
        }),
      paymentStatus: (paymentId: string) =>
        request<{
          paymentId: string;
          providerRef: string;
          status: 'initiated' | 'completed' | 'failed';
          amount: string;
          currency: string;
          createdAt: string;
          donationId: string;
          donationStatus: string;
          fundName: string;
        }>(`/me/giving/payments/${paymentId}`),
      community: () =>
        request<{
          groups: { id: string; name: string; meetingDay: number | null; meetingTime: string | null; location: string | null }[];
          ministries: { id: string; name: string; role: string; status: string }[];
        }>('/me/community'),
      readingPlans: () =>
        request<{
          items: { id: string; title: string; description: string | null; durationDays: number; completedDays: number }[];
        }>('/me/reading-plans'),
      completeReadingDay: (planId: string, dayNumber: number) =>
        request<{ id?: string; ok?: boolean }>(`/me/reading-plans/${planId}/complete-day`, {
          method: 'POST',
          body: { dayNumber },
        }),
      createDataRequest: (body: { requestType: 'account_deletion' | 'data_export' | 'data_correction'; note?: string }) =>
        request<{ id: string; requestType: string; status: string; createdAt: string }>('/me/data-requests', {
          method: 'POST',
          body,
        }),
      myDataRequests: () =>
        request<{
          items: { id: string; requestType: string; status: string; note: string | null; createdAt: string; resolvedAt: string | null }[];
        }>('/me/data-requests'),
    },

    dashboard: {
      summary: () =>
        request<{
          members: {
            total: number;
            byStatus: Record<string, number>;
            newLast30Days: number;
            newMembersDeltaPct: number | null;
            newVisitors30Days: number;
            newVisitorsDeltaPct: number | null;
            recent: { id: string; name: string; status: string; joinedAt: string | null; branchName: string | null }[];
          };
          attendance: {
            weekly: { weekStart: string; attendees: number }[];
            thisWeek: number;
            deltaPct: number | null;
            ratePct: number | null;
          };
          events: { id: string; title: string; startsAt: string; location: string | null; category: string }[];
          followups: {
            visitorsPending: number;
            visitorsOverdue: number;
            openPastoralCases: number;
            openWelfareCases: number;
          };
          ministryEngagement: { name: string; members: number; pct: number }[];
          churchHealth: { score: number; components: { label: string; ok: boolean }[] };
          branches: { total: number };
          services: {
            total: number;
            upcoming: {
              id: string;
              name: string;
              dayOfWeek: number;
              startTime: string;
              branchName: string | null;
              nextDate: string | null;
            }[];
          };
        }>('/dashboard/summary'),
      giving: () =>
        request<{
          currency: string;
          totalLast30Days: string;
          deltaPct: number | null;
          donationCount30Days: number;
          byFund: { fundId: string; fundName: string; total: string; pct: number }[];
        }>('/dashboard/giving'),
    },

    platform: {
      overview: () =>
        request<{
          tenants: { total: number; active: number; pending: number; suspended: number };
          members: { total: number };
          plans: { id: string; code: string; name: string; monthlyPrice: string; currency: string }[];
          mrr: { total: string; currency: string; activeSubscriptions: number };
          revenueTrend: { month: string; total: string }[];
          plansDistribution: { planName: string; count: number; pct: number }[];
          recentTenants: { id: string; name: string; status: string; createdAt: string; planName: string | null; memberCount: number }[];
          systemHealth: { status: string; database: boolean; api: boolean; apiUptimeSeconds: number };
        }>('/platform/overview'),
      tenants: (query?: { q?: string; page?: number; pageSize?: number }) =>
        request<
          PaginatedResult<
            TenantSummary & {
              timezone: string;
              currency: string;
              country: string | null;
              subscription: { plan: string; status: string } | null;
              memberCount: number;
              branchCount: number;
            }
          >
        >('/platform/tenants', { query }),
      tenantDetail: (id: string) =>
        request<{
          tenant: { id: string; name: string; slug: string; status: string; timezone: string; currency: string; country: string | null; createdAt: string };
          subscription: { plan: string; planCode: string; status: string; currentPeriodEnd: string | null; priceMonthly: string | null } | null;
          usage: { member_count: number; branch_count: number };
          domains: { domain: string; isPrimary: boolean; verifiedAt: string | null }[];
          recentAudit: { action: string; createdAt: string; actorEmail: string | null }[];
        }>(`/platform/tenants/${id}`),
      setTenantStatus: (id: string, status: 'active' | 'suspended' | 'pending') =>
        request<{ id: string; name: string; slug: string; status: string }>(`/platform/tenants/${id}/status`, {
          method: 'POST',
          body: { status },
        }),
      invoices: (query?: { status?: string; page?: number; pageSize?: number }) =>
        request<{
          items: {
            id: string;
            invoiceNumber: string;
            tenantName: string;
            planName: string;
            periodStart: string;
            periodEnd: string;
            amount: string;
            currency: string;
            status: string;
            issuedAt: string;
            paidAt: string | null;
          }[];
          total: number;
          page: number;
          pageSize: number;
          outstanding: string;
          collected: string;
        }>('/platform/invoices', { query }),
      issueInvoices: () =>
        request<{ created: number; skipped: number; periodStart: string; periodEnd: string }>(
          '/platform/invoices/issue',
          { method: 'POST' },
        ),
      markInvoicePaid: (id: string) =>
        request<{ id: string; status: string; paidAt: string }>(`/platform/invoices/${id}/paid`, {
          method: 'POST',
        }),
      changePlan: (id: string, planCode: string) =>
        request<{ plan: string; planCode: string; status: string }>(`/platform/tenants/${id}/subscription`, {
          method: 'POST',
          body: { planCode },
        }),
      exportTenant: (id: string) =>
        request<{
          exportedAt: string;
          format: string;
          counts: { members: number; branches: number; services: number; donations: number };
        }>(`/platform/tenants/${id}/export`),
      offboardTenant: (id: string, confirmSlug: string) =>
        request<{ ok: true; offboarded: string }>(`/platform/tenants/${id}/offboard`, {
          method: 'POST',
          body: { confirmSlug },
        }),
      plans: () =>
        request<{
          items: {
            id: string;
            code: string;
            name: string;
            priceMonthly: string;
            currency: string;
            maxMembers: number | null;
            features: string[] | null;
            isActive: boolean;
            subscribers: number;
          }[];
        }>('/platform/plans'),
      audit: (page?: number) =>
        request<{
          items: {
            id: string;
            tenantId: string | null;
            action: string;
            actorEmail: string | null;
            resourceType: string | null;
            resourceId: string | null;
            metadata: Record<string, unknown>;
            createdAt: string;
          }[];
          total: number;
          page: number;
          pageSize: number;
        }>('/platform/audit', { query: { page } }),
    },

    analytics: {
      overview: () =>
        request<{
          memberGrowth: { month: string; joined: number }[];
          memberStatus: { status: string; count: number }[];
          givingTrend: { month: string; total: string; donations: number }[];
          attendanceTrend: { month: string; sessions: number; attendees: number }[];
          engagement: { group_members: number; ministry_members: number; volunteers: number };
        }>('/analytics/overview'),
    },

    staff: {
      list: () =>
        request<{
          items: {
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
          }[];
        }>('/staff'),
      roles: () =>
        request<{ items: { id: string; key: string; name: string; description: string | null }[] }>('/staff/roles'),
      invites: () =>
        request<{
          items: {
            id: string;
            email: string;
            roleKey: string | null;
            roleName: string | null;
            expiresAt: string;
            acceptedAt: string | null;
            createdAt: string;
          }[];
        }>('/staff/invites'),
      createInvite: (body: { email: string; roleKey: string }) =>
        request<{ id: string; email: string; roleKey: string; expiresAt: string; token?: string }>('/staff/invites', {
          method: 'POST',
          body,
        }),
      revokeInvite: (id: string) => request<{ ok: true }>(`/staff/invites/${id}`, { method: 'DELETE' }),
      changeRole: (userId: string, body: { roleKey: string }) =>
        request<{ ok: true }>(`/staff/${userId}/role`, { method: 'PATCH', body }),
      setStatus: (userId: string, status: 'active' | 'suspended') =>
        request<{ ok: true }>(`/staff/${userId}/status`, { method: 'PATCH', body: { status } }),
      deactivate: (userId: string) => request<{ ok: true }>(`/staff/${userId}`, { method: 'DELETE' }),
      dataRequests: () =>
        request<{
          items: {
            id: string;
            userId: string;
            requestType: string;
            status: string;
            note: string | null;
            createdAt: string;
            resolvedAt: string | null;
          }[];
        }>('/staff/data-requests'),
      exportDataRequest: (id: string) => request<Record<string, unknown>>(`/staff/data-requests/${id}/export`, { method: 'POST' }),
      eraseDataRequest: (id: string) => request<{ ok: true }>(`/staff/data-requests/${id}/erase`, { method: 'POST' }),
      resolveDataRequest: (id: string, body: { status: 'in_progress' | 'completed' | 'rejected'; note?: string }) =>
        request<{ id: string; status: string }>(`/staff/data-requests/${id}`, { method: 'PATCH', body }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
