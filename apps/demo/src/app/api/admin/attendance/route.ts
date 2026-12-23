import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { ADMIN_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asInt } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(ADMIN_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const sessions = db
      .prepare(
        `SELECT s.id, s.session_date, s.recorded_by, sv.title AS service,
                COALESCE(SUM(h.headcount),0) AS total
         FROM attendance_sessions s
         JOIN services sv ON sv.id = s.service_id
         LEFT JOIN attendance_headcounts h ON h.session_id = s.id
         WHERE s.tenant_id = ?
         GROUP BY s.id
         ORDER BY s.session_date DESC LIMIT 12`
      )
      .all(tenantId);

    const services = db
      .prepare("SELECT id, title, day_of_week, start_time FROM services WHERE tenant_id = ? ORDER BY id")
      .all(tenantId);

    return NextResponse.json({ sessions, services });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireSession(["owner", "admin"]);
    const tenantId = session.user.tenant_id!;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const serviceId = asInt(body.serviceId, 0);
    const sessionDate = String(body.sessionDate ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    const adults = asInt(body.adults, 0);
    const youth = asInt(body.youth, 0);
    const children = asInt(body.children, 0);

    if (!serviceId) return NextResponse.json({ error: "Select a service" }, { status: 400 });
    if (adults + youth + children <= 0) {
      return NextResponse.json({ error: "Enter at least one headcount" }, { status: 400 });
    }

    const db = getDB();
    const svc = db.prepare("SELECT id, title FROM services WHERE id = ? AND tenant_id = ?").get(serviceId, tenantId) as
      | { id: number; title: string }
      | undefined;
    if (!svc) return NextResponse.json({ error: "Service not found in your church" }, { status: 404 });

    const sid = db
      .prepare("INSERT INTO attendance_sessions (tenant_id, service_id, session_date, status, recorded_by) VALUES (?,?,?,'recorded',?)")
      .run(tenantId, serviceId, sessionDate, session.user.full_name).lastInsertRowid as number;

    const ins = db.prepare("INSERT INTO attendance_headcounts (session_id, category, headcount) VALUES (?,?,?)");
    ins.run(sid, "adults", adults);
    ins.run(sid, "youth", youth);
    ins.run(sid, "children", children);

    db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
      .run(tenantId, session.user.id, "attendance_recorded", "attendance_sessions", `${svc.title} on ${sessionDate}`);

    return NextResponse.json({ ok: true, sessionId: sid, total: adults + youth + children });
  });
}
