import { redirect } from "next/navigation";
import { getSession, ADMIN_ROLES } from "@/lib/auth";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!ADMIN_ROLES.includes(session.user.role)) redirect(session.user.role === "platform_admin" ? "/platform" : "/login");

  const nav = [
    { href: "/admin", label: "Overview" },
    { href: "/admin/members", label: "Members" },
    { href: "/admin/attendance", label: "Attendance" },
    { href: "/admin/giving", label: "Giving & Finance" },
    { href: "/admin/groups", label: "Groups" },
    { href: "/admin/announcements", label: "Announcements" },
  ];

  return (
    <PortalShell
      portalName="Church Admin"
      portalHome="/admin"
      userName={session.user.full_name}
      userRole={session.user.role}
      tenantName={session.tenant?.name ?? null}
      nav={nav}
    >
      {children}
    </PortalShell>
  );
}
