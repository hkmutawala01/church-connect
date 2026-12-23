import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { PLATFORM_ROLES } from "@/lib/auth";
import { handle, requireSession } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    await requireSession(PLATFORM_ROLES);
    const db = getDB();

    const tenants = db
      .prepare(
        `SELECT t.id, t.slug, t.name, t.city, t.country, t.currency, t.plan_code, t.is_active, t.created_at,
                (SELECT COUNT(*) FROM members m WHERE m.tenant_id = t.id) AS member_count,
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id) AS staff_count,
                (SELECT COALESCE(SUM(d.amount),0) FROM donations d WHERE d.tenant_id = t.id AND d.status='completed') AS lifetime_giving,
                (SELECT COUNT(*) FROM donations d WHERE d.tenant_id = t.id AND d.donated_at >= date('now','-30 days')) AS gifts_last_30d
         FROM tenants t ORDER BY t.created_at`
      )
      .all();

    const plans = db.prepare("SELECT code, name, price_kes, max_members, features FROM plans ORDER BY price_kes").all();

    const totalGiving = tenants.reduce((sum: number, t: any) => sum + (t.lifetime_giving || 0), 0);
    const activeTenants = tenants.filter((t: any) => t.is_active).length;
    const totalMembers = tenants.reduce((sum: number, t: any) => sum + (t.member_count || 0), 0);

    const recentLog = db
      .prepare(
        `SELECT a.action, a.entity, a.detail, a.created_at, t.name AS tenant
         FROM audit_log a LEFT JOIN tenants t ON t.id = a.tenant_id
         ORDER BY a.id DESC LIMIT 12`
      )
      .all();

    return NextResponse.json({
      tenants,
      plans,
      stats: { activeTenants, totalTenants: tenants.length, totalMembers, totalGiving },
      recentLog,
    });
  });
}
