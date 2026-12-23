import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { PLATFORM_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asInt, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function POST(req: Request) {
  return handle(async () => {
    await requireSession(PLATFORM_ROLES);
    const db = getDB();
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const action = asString(body.action);
    const tenantId = asInt(body.tenantId, 0);

    if (action === "set_active") {
      const isActive = asInt(body.isActive, 0) ? 1 : 0;
      if (!tenantId) return NextResponse.json({ error: "Missing tenant" }, { status: 400 });
      const t = db.prepare("SELECT id, name FROM tenants WHERE id = ?").get(tenantId) as { id: number; name: string } | undefined;
      if (!t) return NextResponse.json({ error: "Tenant not found" }, { status: 404 });

      db.prepare("UPDATE tenants SET is_active = ? WHERE id = ?").run(isActive, tenantId);
      db.prepare("INSERT INTO audit_log (tenant_id, action, entity, detail) VALUES (?,?,?,?)")
        .run(tenantId, "tenant_" + (isActive ? "activated" : "suspended"), "tenants", t.name);
      return NextResponse.json({ ok: true });
    }

    if (action === "change_plan") {
      const planCode = asString(body.planCode);
      if (!tenantId || !planCode) return NextResponse.json({ error: "Missing tenant or plan" }, { status: 400 });
      const plan = db.prepare("SELECT code FROM plans WHERE code = ?").get(planCode);
      if (!plan) return NextResponse.json({ error: "Unknown plan" }, { status: 404 });

      db.prepare("UPDATE tenants SET plan_code = ? WHERE id = ?").run(planCode, tenantId);
      db.prepare("INSERT INTO audit_log (tenant_id, action, entity, detail) VALUES (?,?,?,?)")
        .run(tenantId, "tenant_plan_changed", "tenants", `plan → ${planCode}`);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  });
}
