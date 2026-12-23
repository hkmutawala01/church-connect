import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { ADMIN_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asInt, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(ADMIN_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const donations = db
      .prepare(
        `SELECT d.id, d.amount, d.channel, d.reference, d.status, d.donated_at, f.name AS fund,
                m.full_name AS donor
         FROM donations d
         JOIN funds f ON f.id = d.fund_id
         LEFT JOIN members m ON m.id = d.member_id
         WHERE d.tenant_id = ?
         ORDER BY d.donated_at DESC LIMIT 100`
      )
      .all(tenantId);

    const funds = db
      .prepare(
        `SELECT f.id, f.name, f.restricted,
                COALESCE(SUM(CASE WHEN d.status='completed' THEN d.amount END),0) AS total,
                COUNT(CASE WHEN d.status='completed' THEN 1 END) AS gifts
         FROM funds f LEFT JOIN donations d ON d.fund_id = f.id
         WHERE f.tenant_id = ?
         GROUP BY f.id ORDER BY f.id`
      )
      .all(tenantId);

    const monthTotal = (
      db.prepare(
        "SELECT COALESCE(SUM(amount),0) AS t FROM donations WHERE tenant_id = ? AND status='completed' AND donated_at >= date('now','-30 days')"
      ).get(tenantId) as { t: number }
    ).t;

    const pledges = db
      .prepare(
        `SELECT p.amount, p.fulfilled_amount, p.due_date, m.full_name AS member, f.name AS fund
         FROM pledges p JOIN members m ON m.id = p.member_id JOIN funds f ON f.id = p.fund_id
         WHERE p.tenant_id = ? ORDER BY p.due_date`
      )
      .all(tenantId);

    const members = db
      .prepare("SELECT id, full_name FROM members WHERE tenant_id = ? ORDER BY full_name LIMIT 300")
      .all(tenantId);

    return NextResponse.json({ donations, funds, monthTotal, pledges, members });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireSession(["owner", "admin", "finance"]);
    const tenantId = session.user.tenant_id!;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const memberId = asInt(body.memberId, 0) || null;
    const fundId = asInt(body.fundId, 0);
    const amount = asInt(body.amount, 0);
    const channel = ["mpesa", "cash", "bank", "card"].includes(asString(body.channel)) ? asString(body.channel) : "cash";

    if (!fundId) return NextResponse.json({ error: "Select a fund" }, { status: 400 });
    if (amount < 10) return NextResponse.json({ error: "Minimum amount is KES 10" }, { status: 400 });

    const db = getDB();
    const fund = db.prepare("SELECT id, name FROM funds WHERE id = ? AND tenant_id = ?").get(fundId, tenantId) as
      | { id: number; name: string }
      | undefined;
    if (!fund) return NextResponse.json({ error: "Fund not found in your church" }, { status: 404 });

    const reference = `${channel.toUpperCase()}-${Math.floor(100000 + Math.random() * 900000)}`;
    db.prepare(
      "INSERT INTO donations (tenant_id, member_id, fund_id, amount, channel, reference, status, donated_at) VALUES (?,?,?,?,?,?,'completed',datetime('now'))"
    ).run(tenantId, memberId, fundId, amount, channel, reference);

    db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
      .run(tenantId, session.user.id, "donation_recorded", "donations", `${amount} KES to ${fund.name} via ${channel}`);

    return NextResponse.json({ ok: true, reference });
  });
}
