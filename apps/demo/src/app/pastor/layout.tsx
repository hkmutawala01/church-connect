import { redirect } from "next/navigation";
import { getSession, PASTOR_ROLES } from "@/lib/auth";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function PastorLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!PASTOR_ROLES.includes(session.user.role)) redirect(session.user.role === "platform_admin" ? "/platform" : "/admin");

  const nav = [
    { href: "/pastor", label: "Overview" },
    { href: "/pastor/care", label: "Pastoral Care" },
    { href: "/pastor/prayer", label: "Prayer Requests" },
    { href: "/pastor/sermons", label: "Sermons" },
  ];

  return (
    <PortalShell
      portalName="Pastor Portal"
      portalHome="/pastor"
      userName={session.user.full_name}
      userRole={session.user.role}
      tenantName={session.tenant?.name ?? null}
      nav={nav}
    >
      {children}
    </PortalShell>
  );
}
