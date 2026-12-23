import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { PASTOR_ROLES } from "@/lib/auth";
import { handle, requireSession } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(PASTOR_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const openCare = (
      db.prepare("SELECT COUNT(*) AS c FROM care_cases WHERE tenant_id = ? AND status != 'closed'").get(tenantId) as { c: number }
    ).c;
    const highPriority = (
      db.prepare("SELECT COUNT(*) AS c FROM care_cases WHERE tenant_id = ? AND priority = 'high' AND status != 'closed'").get(tenantId) as { c: number }
    ).c;
    const activePrayer = (
      db.prepare("SELECT COUNT(*) AS c FROM prayer_requests WHERE tenant_id = ? AND status != 'answered'").get(tenantId) as { c: number }
    ).c;
    const answeredPrayer = (
      db.prepare("SELECT COUNT(*) AS c FROM prayer_requests WHERE tenant_id = ? AND status = 'answered'").get(tenantId) as { c: number }
    ).c;

    const upcomingCare = db
      .prepare(
        `SELECT c.id, c.category, c.summary, c.priority, c.status, c.due_date,
                m.full_name AS member
         FROM care_cases c JOIN members m ON m.id = c.member_id
         WHERE c.tenant_id = ? AND c.status != 'closed'
         ORDER BY CASE c.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, c.due_date
         LIMIT 10`
      )
      .all(tenantId);

    const recentPrayer = db
      .prepare(
        `SELECT p.id, p.title, p.body, p.status, p.created_at, m.full_name AS member
         FROM prayer_requests p LEFT JOIN members m ON m.id = p.member_id
         WHERE p.tenant_id = ? AND p.is_private = 0
         ORDER BY p.created_at DESC LIMIT 8`
      )
      .all(tenantId);

    const recentSermons = db
      .prepare("SELECT id, title, series, preacher, scripture, preached_at FROM sermons WHERE tenant_id = ? ORDER BY preached_at DESC LIMIT 5")
      .all(tenantId);

    return NextResponse.json({
      tenant: session.tenant?.name,
      openCare,
      highPriority,
      activePrayer,
      answeredPrayer,
      upcomingCare,
      recentPrayer,
      recentSermons,
    });
  });
}
