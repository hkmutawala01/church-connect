import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { handle } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ user: null }, { status: 401 });
    }
    return NextResponse.json({
      user: {
        id: session.user.id,
        email: session.user.email,
        fullName: session.user.full_name,
        role: session.user.role,
        tenantId: session.user.tenant_id,
        tenantName: session.tenant?.name ?? null,
      },
    });
  });
}
