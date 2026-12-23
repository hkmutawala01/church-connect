import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { handle } from "@/lib/api";

export const runtime = "nodejs";

const TENANT_SLUG = "hkm";

export async function GET() {
  return handle(async () => {
    const db = getDB();
    const tenant = db.prepare("SELECT * FROM tenants WHERE slug = ?").get(TENANT_SLUG) as
      | { id: number; name: string; city: string; country: string; currency: string }
      | undefined;
    if (!tenant) throw new Error("Public tenant not configured");

    const events = db
      .prepare("SELECT title, starts_at, location, description FROM events WHERE tenant_id = ? AND starts_at >= date('now') ORDER BY starts_at LIMIT 6")
      .all(tenant.id);
    const sermons = db
      .prepare("SELECT title, series, preacher, scripture, summary, preached_at FROM sermons WHERE tenant_id = ? ORDER BY preached_at DESC LIMIT 6")
      .all(tenant.id);
    const announcements = db
      .prepare("SELECT title, body, published_at FROM announcements WHERE tenant_id = ? ORDER BY published_at DESC LIMIT 5")
      .all(tenant.id);
    const services = db
      .prepare("SELECT title, day_of_week, start_time FROM services WHERE tenant_id = ? ORDER BY id")
      .all(tenant.id);
    const funds = db
      .prepare("SELECT name, description FROM funds WHERE tenant_id = ? ORDER BY id")
      .all(tenant.id);
    const memberCount = (
      db.prepare("SELECT COUNT(*) AS c FROM members WHERE tenant_id = ? AND status IN ('member','regular')").get(tenant.id) as { c: number }
    ).c;

    return NextResponse.json({ tenant, services, events, sermons, announcements, funds, memberCount });
  });
}
