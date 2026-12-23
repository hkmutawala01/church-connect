import { createHmac, timingSafeEqual, scryptSync } from "node:crypto";
import { cookies } from "next/headers";
import { getDB, type Role, type User, type Tenant } from "./db";

export const SESSION_COOKIE = "cc_session";
const SESSION_TTL_SECONDS = 7 * 24 * 3600;

/**
 * Session signing secret (audit round 3, H7): NO fallback in production.
 * With the old constant fallback, deploying the demo app without
 * SESSION_SECRET meant anyone could forge its session cookies. Dev keeps
 * the fixed dev secret.
 */
function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET must be set (>= 32 characters) in production — refusing to sign sessions with a known default secret.",
    );
  }
  return "cc_dev_secret_change_in_production";
}

export interface SessionUser {
  id: number;
  tenant_id: number | null;
  email: string;
  full_name: string;
  role: Role;
  phone: string;
}

export interface SessionContext {
  user: SessionUser;
  tenant: Tenant | null; // null for platform users
}

// ---------------- password ----------------

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

// ---------------- session token (stateless HMAC) ----------------

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export function signSessionToken(userId: number): string {
  const payload = b64url(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_SECONDS * 1000 }));
  const sig = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): number | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data.uid !== "number" || typeof data.exp !== "number") return null;
    if (Date.now() > data.exp) return null;
    return data.uid;
  } catch {
    return null;
  }
}

// ---------------- session lookup ----------------

export async function getSession(): Promise<SessionContext | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const uid = verifySessionToken(token);
  if (uid === null) return null;

  const db = getDB();
  const user = db.prepare(
    "SELECT id, tenant_id, email, full_name, role, phone, is_active FROM users WHERE id = ?"
  ).get(uid) as (User & { is_active: number }) | undefined;
  if (!user || !user.is_active) return null;

  let tenant: Tenant | null = null;
  if (user.tenant_id) {
    tenant = (db.prepare("SELECT * FROM tenants WHERE id = ?").get(user.tenant_id) as Tenant) || null;
  }

  return {
    user: {
      id: user.id,
      tenant_id: user.tenant_id ?? null,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      phone: user.phone,
    },
    tenant,
  };
}

// ---------------- role helpers ----------------

export const ADMIN_ROLES: Role[] = ["owner", "admin", "finance", "pastor"];
export const PASTOR_ROLES: Role[] = ["pastor", "owner"];
export const PLATFORM_ROLES: Role[] = ["platform_admin"];

export function homeForRole(role: Role): string {
  switch (role) {
    case "platform_admin":
      return "/platform";
    case "pastor":
      return "/pastor";
    default:
      return "/admin";
  }
}
