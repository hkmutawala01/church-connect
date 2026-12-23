import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { handle } from "@/lib/api";

export const runtime = "nodejs";

export async function POST() {
  return handle(async () => {
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
    return res;
  });
}
