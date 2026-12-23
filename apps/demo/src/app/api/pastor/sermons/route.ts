import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { PASTOR_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(PASTOR_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const sermons = db
      .prepare("SELECT id, title, series, preacher, scripture, summary, preached_at FROM sermons WHERE tenant_id = ? ORDER BY preached_at DESC LIMIT 100")
      .all(tenantId);

    return NextResponse.json({ sermons });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireSession(PASTOR_ROLES);
    const tenantId = session.user.tenant_id!;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const title = asString(body.title).trim();
    const series = asString(body.series).trim();
    const preacher = asString(body.preacher, session.user.full_name).trim();
    const scripture = asString(body.scripture).trim();
    const summary = asString(body.summary).trim();
    const preachedAt = String(body.preachedAt ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10);

    if (title.length < 3) return NextResponse.json({ error: "Provide the sermon title" }, { status: 400 });

    const db = getDB();
    db.prepare(
      "INSERT INTO sermons (tenant_id, title, series, preacher, scripture, summary, preached_at) VALUES (?,?,?,?,?,?,?)"
    ).run(tenantId, title, series, preacher, scripture, summary, preachedAt + " 09:00:00");

    db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
      .run(tenantId, session.user.id, "sermon_added", "sermons", title);

    return NextResponse.json({ ok: true });
  });
}
