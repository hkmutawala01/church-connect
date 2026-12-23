import { NextResponse } from "next/server";
import { getDB } from "@/lib/db";
import { ADMIN_ROLES, PASTOR_ROLES } from "@/lib/auth";
import { handle, requireSession } from "@/lib/api";

export const runtime = "nodejs";

export async function GET() {
  return handle(async () => {
    const session = await requireSession([...ADMIN_ROLES, ...PASTOR_ROLES]);
    const tenantId = session.user.tenant_id!;
    const db = getDB();

    const groups = db
      .prepare(
        `SELECT g.id, g.name, g.category, g.meets_on, m.full_name AS leader,
                (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS members
         FROM groups g LEFT JOIN members m ON m.id = g.leader_member_id
         WHERE g.tenant_id = ?
         ORDER BY g.name`
      )
      .all(tenantId);

    return NextResponse.json({ groups });
  });
}
