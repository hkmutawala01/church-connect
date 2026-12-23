import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { ADMIN_ROLES } from "@/lib/auth";
import { handle, requireSession } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(ADMIN_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const memberCount = (db.prepare("SELECT COUNT(*) AS c FROM members WHERE tenant_id = ?").get(tenantId) as { c: number }).c;
    const newMembers30 = (
      db.prepare("SELECT COUNT(*) AS c FROM members WHERE tenant_id = ? AND joined_at >= date('now','-30 days')").get(tenantId) as { c: number }
    ).c;

    const lastSunday = db
      .prepare(
        `SELECT s.session_date,
                COALESCE(SUM(h.headcount),0) AS total
         FROM attendance_sessions s
         JOIN attendance_headcounts h ON h.session_id = s.id
         WHERE s.tenant_id = ?
         GROUP BY s.id
         ORDER BY s.session_date DESC LIMIT 1`
      )
      .get(tenantId) as { session_date: string; total: number } | undefined;

    const givingMonth = (
      db.prepare(
        "SELECT COALESCE(SUM(amount),0) AS total FROM donations WHERE tenant_id = ? AND status='completed' AND donated_at >= date('now','-30 days')"
      ).get(tenantId) as { total: number }
    ).total;
    const givingAll = (
      db.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM donations WHERE tenant_id = ? AND status='completed'").get(tenantId) as { total: number }
    ).total;

    const openCare = (
      db.prepare("SELECT COUNT(*) AS c FROM care_cases WHERE tenant_id = ? AND status != 'closed'").get(tenantId) as { c: number }
    ).c;
    const openPrayer = (
      db.prepare("SELECT COUNT(*) AS c FROM prayer_requests WHERE tenant_id = ? AND status != 'answered'").get(tenantId) as { c: number }
    ).c;
    const contactMessages = (
      db.prepare("SELECT COUNT(*) AS c FROM contact_messages WHERE tenant_id = ?").get(tenantId) as { c: number }
    ).c;

    const attendanceTrend = db
      .prepare(
        `SELECT s.session_date AS date, COALESCE(SUM(h.headcount),0) AS total
         FROM attendance_sessions s
         JOIN attendance_headcounts h ON h.session_id = s.id
         WHERE s.tenant_id = ?
         GROUP BY s.id
         ORDER BY s.session_date DESC LIMIT 8`
      )
      .all(tenantId)
      .reverse();

    const givingByFund = db
      .prepare(
        `SELECT f.name AS fund, COALESCE(SUM(d.amount),0) AS total, COUNT(d.id) AS gifts
         FROM funds f LEFT JOIN donations d ON d.fund_id = f.id AND d.status='completed'
         WHERE f.tenant_id = ?
         GROUP BY f.id ORDER BY total DESC`
      )
      .all(tenantId);

    const recentDonations = db
      .prepare(
        `SELECT d.amount, d.channel, d.reference, d.donated_at, f.name AS fund,
                m.full_name AS donor
         FROM donations d
         JOIN funds f ON f.id = d.fund_id
         LEFT JOIN members m ON m.id = d.member_id
         WHERE d.tenant_id = ?
         ORDER BY d.donated_at DESC LIMIT 8`
      )
      .all(tenantId);

    return NextResponse.json({
      tenant: session.tenant?.name,
      memberCount,
      newMembers30,
      lastSunday,
      givingMonth,
      givingAll,
      openCare,
      openPrayer,
      contactMessages,
      attendanceTrend,
      givingByFund,
      recentDonations,
    });
  });
}
