import { redirect } from "next/navigation";
import { getSession, PLATFORM_ROLES } from "@/lib/auth";
import PortalShell from "@/components/PortalShell";

export const dynamic = "force-dynamic";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!PLATFORM_ROLES.includes(session.user.role)) redirect("/admin");

  const nav = [{ href: "/platform", label: "Tenants & Plans" }];

  return (
    <PortalShell
      portalName="Platform Console"
      portalHome="/platform"
      userName={session.user.full_name}
      userRole={session.user.role}
      tenantName={null}
      nav={nav}
    >
      {children}
    </PortalShell>
  );
}
