import { NextResponse } from "next/server";
import { getSession, type SessionContext } from "./auth";
import type { Role } from "./db";

/**
 * Wrap an API handler so that:
 *  1. every success response is JSON,
 *  2. every thrown error becomes a JSON {error} response (never an HTML page),
 *  3. unexpected failures return 500 JSON instead of crashing the route.
 */
export function handle<T>(fn: () => Promise<NextResponse<T> | NextResponse>) {
  return Promise.resolve()
    .then(fn)
    .catch((err: unknown) => {
      if (err instanceof ApiError) {
        // Expected application-level rejection (401/403/404/400) — respond
        // as JSON but do not pollute the dev-server log.
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      const message = err instanceof Error ? err.message : "Unexpected server error";
      console.error("[api]", err);
      return NextResponse.json({ error: message }, { status: 500 });
    });
}

/** Read a JSON body defensively — returns null when the body is not valid JSON. */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const ct = req.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return null;
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Require an authenticated session, optionally with one of the allowed roles. */
export async function requireSession(allowedRoles?: Role[]): Promise<SessionContext> {
  const session = await getSession();
  if (!session) throw new ApiError(401, "Not signed in");
  if (allowedRoles && !allowedRoles.includes(session.user.role)) {
    throw new ApiError(403, "You do not have permission to perform this action");
  }
  if (allowedRoles && session.user.role !== "platform_admin" && session.user.tenant_id === null) {
    throw new ApiError(403, "No church workspace associated with this account");
  }
  return session;
}

export function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

export function asInt(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : fallback;
}
