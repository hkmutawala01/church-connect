import { NextResponse } from "next/server";
import { handle, readJson, asString, asInt } from "@/lib/api";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";

/**
 * Demo-only giving preview. It never creates a donation or claims to contact
 * M-Pesa; production giving is handled by the API payment integration.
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

    const reference = `DEMO-${randomUUID()}`;

    return NextResponse.json({
      ok: true,
      simulation: true,
      message: `Demo only: no payment was initiated and no money moved. Thank you for previewing giving, ${donorName}.`,
      reference,
      amount,
      fund: fundName,
    }, { status: 202 });
  });
}
