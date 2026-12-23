import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { ADMIN_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return handle(async () => {
    const session = await requireSession(ADMIN_ROLES);
    const tenantId = session.user.tenant_id!;
    const url = new URL(req.url);
    const q = asString(url.searchParams.get("q")).trim().toLowerCase();

    const db = getDB();
    const members = q
      ? db
          .prepare(
            "SELECT id, member_code, full_name, phone, email, status, joined_at FROM members WHERE tenant_id = ? AND LOWER(full_name) LIKE ? ORDER BY full_name LIMIT 200"
          )
          .all(tenantId, `%${q}%`)
      : db
          .prepare("SELECT id, member_code, full_name, phone, email, status, joined_at FROM members WHERE tenant_id = ? ORDER BY full_name LIMIT 200")
          .all(tenantId);

    return NextResponse.json({ members });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireSession(["owner", "admin"]);
    const tenantId = session.user.tenant_id!;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const fullName = asString(body.fullName).trim();
    const phone = asString(body.phone).trim();
    const email = asString(body.email).trim();
    const status = ["member", "regular", "visitor"].includes(asString(body.status)) ? asString(body.status) : "member";

    if (fullName.length < 3) {
      return NextResponse.json({ error: "Enter the member's full name" }, { status: 400 });
    }

    const db = getDB();
    const count = (db.prepare("SELECT COUNT(*) AS c FROM members WHERE tenant_id = ?").get(tenantId) as { c: number }).c;
    const prefix = db.prepare("SELECT slug FROM tenants WHERE id = ?").get(tenantId) as { slug: string };
    const code = `${prefix.slug.toUpperCase().slice(0, 3)}-${String(count + 1).padStart(4, "0")}`;

    const result = db
      .prepare("INSERT INTO members (tenant_id, member_code, full_name, phone, email, status, joined_at) VALUES (?,?,?,?,?,?,date('now'))")
      .run(tenantId, code, fullName, phone, email, status);

    db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
      .run(tenantId, session.user.id, "member_added", "members", `${fullName} (${code})`);

    return NextResponse.json({
      ok: true,
      member: { id: result.lastInsertRowid, member_code: code, full_name: fullName, phone, email, status },
    });
  });
}
