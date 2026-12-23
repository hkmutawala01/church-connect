import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { handle, readJson, asString } from "@/lib/api";

export const runtime = "nodejs";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const name = asString(body.name).trim();
    const email = asString(body.email).trim();
    const message = asString(body.message).trim();

    if (!name || !email || !message) {
      return NextResponse.json({ error: "Name, email and message are required" }, { status: 400 });
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
    }

    const db = getDB();
    const tenant = db.prepare("SELECT id FROM tenants WHERE slug = 'hkm'").get() as { id: number } | undefined;
    if (!tenant) throw new Error("Public tenant not configured");

    db.prepare("INSERT INTO contact_messages (tenant_id, name, email, message) VALUES (?,?,?,?)")
      .run(tenant.id, name, email, message);

    return NextResponse.json({ ok: true, message: "Message received. We will get back to you soon. God bless!" });
  });
}
