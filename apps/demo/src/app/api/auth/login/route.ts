import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { verifyPassword, signSessionToken, SESSION_COOKIE, homeForRole } from "@/lib/auth";
import { handle, readJson, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const email = asString(body?.email).trim().toLowerCase();
    const password = asString(body?.password);

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
    }

    const db = getDB();
    const user = db.prepare(
      "SELECT id, tenant_id, email, password_hash, full_name, role, is_active FROM users WHERE email = ?"
    ).get(email) as
      | { id: number; tenant_id: number | null; email: string; password_hash: string; full_name: string; role: string; is_active: number }
      | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }
    if (!user.is_active) {
      return NextResponse.json({ error: "This account has been deactivated. Contact your administrator." }, { status: 403 });
    }

    let tenantName: string | null = null;
    if (user.tenant_id) {
      const t = db.prepare("SELECT name FROM tenants WHERE id = ?").get(user.tenant_id) as { name: string } | undefined;
      tenantName = t?.name ?? null;
    }

    const token = signSessionToken(user.id);
    const res = NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        tenantName,
      },
      redirectTo: homeForRole(user.role as Parameters<typeof homeForRole>[0]),
    });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600,
      secure: false, // preview gateway terminates TLS upstream
    });
    db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity) VALUES (?,?,?,?)")
      .run(user.tenant_id, user.id, "login", "auth");
    return res;
  });
}
