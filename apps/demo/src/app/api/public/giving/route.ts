import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { handle, readJson, asString, asInt } from "@/lib/api";

export const runtime = "nodejs";

/**
 * Public giving endpoint. Simulates an M-Pesa STK-push flow:
 * creates a pending donation, then completes it (the payment provider
 * interface is stubbed in this demo environment).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });

    const donorName = asString(body.donorName).trim();
    const phone = asString(body.phone).trim();
    const amount = asInt(body.amount, 0);
    const fundName = asString(body.fund, "General Fund").trim();
    const channel = asString(body.channel, "mpesa").trim().toLowerCase();

    if (!donorName || donorName.length < 2) {
      return NextResponse.json({ error: "Please enter your full name" }, { status: 400 });
    }
    if (!/^(\+?254|0)7\d{8}$/.test(phone.replace(/\s/g, ""))) {
      return NextResponse.json({ error: "Enter a valid Safaricom number, e.g. 0712 345 678" }, { status: 400 });
    }
    if (amount < 10) {
      return NextResponse.json({ error: "Minimum giving amount is KES 10" }, { status: 400 });
    }
    if (!["mpesa", "card"].includes(channel)) {
      return NextResponse.json({ error: "Unsupported payment channel" }, { status: 400 });
    }

    const db = getDB();
    const tenant = db.prepare("SELECT id FROM tenants WHERE slug = 'hkm'").get() as { id: number } | undefined;
    if (!tenant) throw new Error("Public tenant not configured");

    const fund = db
      .prepare("SELECT id FROM funds WHERE tenant_id = ? AND name = ?")
      .get(tenant.id, fundName) as { id: number } | undefined;
    if (!fund) return NextResponse.json({ error: "Unknown fund selected" }, { status: 400 });

    const reference = `${channel === "mpesa" ? "MPESA" : "CARD"}-${Math.floor(100000 + Math.random() * 900000)}`;
    db.prepare(
      "INSERT INTO donations (tenant_id, member_id, fund_id, amount, channel, reference, status, donated_at) VALUES (?,NULL,?,?,?,?,?,datetime('now'))"
    ).run(tenant.id, fund.id, amount, channel, reference, "completed");

    db.prepare("INSERT INTO audit_log (tenant_id, action, entity, detail) VALUES (?,?,?,?)")
      .run(tenant.id, "public_donation", "donations", `${donorName} gave ${amount} KES via ${channel}`);

    return NextResponse.json({
      ok: true,
      message:
        channel === "mpesa"
          ? `M-Pesa request sent to ${phone}. Enter your PIN to confirm — thank you ${donorName}!`
          : `Card payment confirmed — thank you ${donorName}!`,
      reference,
      amount,
      fund: fundName,
    });
  });
}
