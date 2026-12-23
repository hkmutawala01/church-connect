import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { PASTOR_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asInt, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(PASTOR_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const requests = db
      .prepare(
        `SELECT p.id, p.title, p.body, p.status, p.is_private, p.created_at, m.full_name AS member
         FROM prayer_requests p LEFT JOIN members m ON m.id = p.member_id
         WHERE p.tenant_id = ?
         ORDER BY CASE p.status WHEN 'new' THEN 0 WHEN 'praying' THEN 1 ELSE 2 END, p.created_at DESC
         LIMIT 100`
      )
      .all(tenantId);

    return NextResponse.json({ requests });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireSession(PASTOR_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const action = asString(body.action);

    if (action === "create") {
      const title = asString(body.title).trim();
      const bodyText = asString(body.body).trim();
      if (title.length < 3) return NextResponse.json({ error: "Provide a short prayer topic" }, { status: 400 });

      db.prepare(
        "INSERT INTO prayer_requests (tenant_id, member_id, title, body, status, is_private, created_at) VALUES (?,NULL,?,?, 'new', 0, datetime('now'))"
      ).run(tenantId, title, bodyText);
      db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
        .run(tenantId, session.user.id, "prayer_added", "prayer_requests", title);
      return NextResponse.json({ ok: true });
    }

    if (action === "update_status") {
      const id = asInt(body.id, 0);
      const status = asString(body.status);
      if (!id || !["new", "praying", "answered"].includes(status)) {
        return NextResponse.json({ error: "Invalid status update" }, { status: 400 });
      }
      const existing = db.prepare("SELECT id FROM prayer_requests WHERE id = ? AND tenant_id = ?").get(id, tenantId);
      if (!existing) return NextResponse.json({ error: "Prayer request not found" }, { status: 404 });

      db.prepare("UPDATE prayer_requests SET status = ? WHERE id = ? AND tenant_id = ?").run(status, id, tenantId);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  });
}
