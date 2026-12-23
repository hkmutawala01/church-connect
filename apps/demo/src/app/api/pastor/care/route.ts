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

    const cases = db
      .prepare(
        `SELECT c.id, c.category, c.summary, c.priority, c.status, c.due_date, c.created_at,
                m.full_name AS member, u.full_name AS assigned_to_name
         FROM care_cases c
         JOIN members m ON m.id = c.member_id
         LEFT JOIN users u ON u.id = c.assigned_to
         WHERE c.tenant_id = ?
         ORDER BY CASE c.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                  CASE c.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END
         LIMIT 100`
      )
      .all(tenantId);

    const members = db
      .prepare("SELECT id, full_name FROM members WHERE tenant_id = ? ORDER BY full_name LIMIT 300")
      .all(tenantId);

    return NextResponse.json({ cases, members });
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
      const memberId = asInt(body.memberId, 0);
      const category = asString(body.category, "counseling");
      const summary = asString(body.summary).trim();
      const priority = ["low", "normal", "high"].includes(asString(body.priority)) ? asString(body.priority) : "normal";
      const dueDate = String(body.dueDate ?? "").slice(0, 10);

      if (!memberId) return NextResponse.json({ error: "Select a member" }, { status: 400 });
      if (summary.length < 5) return NextResponse.json({ error: "Describe the care need" }, { status: 400 });

      const member = db.prepare("SELECT id FROM members WHERE id = ? AND tenant_id = ?").get(memberId, tenantId);
      if (!member) return NextResponse.json({ error: "Member not found in your church" }, { status: 404 });

      db.prepare(
        "INSERT INTO care_cases (tenant_id, member_id, category, summary, priority, status, assigned_to, due_date, created_at) VALUES (?,?,?,?,?,'open',?,?,datetime('now'))"
      ).run(tenantId, memberId, category, summary, priority, session.user.id, dueDate);

      db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
        .run(tenantId, session.user.id, "care_case_created", "care_cases", `${category}: ${summary.slice(0, 60)}`);

      return NextResponse.json({ ok: true });
    }

    if (action === "update_status") {
      const id = asInt(body.id, 0);
      const status = asString(body.status);
      if (!id || !["open", "in_progress", "closed"].includes(status)) {
        return NextResponse.json({ error: "Invalid status update" }, { status: 400 });
      }
      const existing = db.prepare("SELECT id FROM care_cases WHERE id = ? AND tenant_id = ?").get(id, tenantId);
      if (!existing) return NextResponse.json({ error: "Care case not found" }, { status: 404 });

      db.prepare("UPDATE care_cases SET status = ? WHERE id = ? AND tenant_id = ?").run(status, id, tenantId);
      db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
        .run(tenantId, session.user.id, "care_case_updated", "care_cases", `case #${id} → ${status}`);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  });
}
