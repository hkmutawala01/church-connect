import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { ADMIN_ROLES } from "@/lib/auth";
import { handle, requireSession, readJson, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession(ADMIN_ROLES);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const announcements = db
      .prepare("SELECT id, title, body, published_at FROM announcements WHERE tenant_id = ? ORDER BY published_at DESC LIMIT 50")
      .all(tenantId);
    const messages = db
      .prepare("SELECT id, name, email, message, created_at FROM contact_messages WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50")
      .all(tenantId);

    return NextResponse.json({ announcements, messages });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireSession(["owner", "admin"]);
    const tenantId = session.user.tenant_id!;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const title = asString(body.title).trim();
    const bodyText = asString(body.body).trim();
    if (title.length < 3 || bodyText.length < 5) {
      return NextResponse.json({ error: "Provide a title and a message" }, { status: 400 });
    }

    const db = getDB();
    db.prepare("INSERT INTO announcements (tenant_id, title, body, published_at) VALUES (?,?,?,datetime('now'))")
      .run(tenantId, title, bodyText);

    db.prepare("INSERT INTO audit_log (tenant_id, user_id, action, entity, detail) VALUES (?,?,?,?,?)")
      .run(tenantId, session.user.id, "announcement_published", "announcements", title);

    return NextResponse.json({ ok: true });
  });
}
