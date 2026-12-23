"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

export interface PortalShellProps {
  portalName: string;
  portalHome: string;
  userName: string;
  userRole: string;
  tenantName: string | null;
  nav: Array<{ href: string; label: string }>;
  children: React.ReactNode;
}

export default function PortalShell({ portalName, portalHome, userName, userRole, tenantName, nav, children }: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function logout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch { /* best effort */ }
    router.push("/login");
    router.refresh();
  }

  const isActive = (href: string) =>
    href === portalHome ? pathname === href : pathname.startsWith(href);

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-navy-800 bg-navy-900 px-4 text-white">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="rounded-lg p-1.5 hover:bg-white/10 md:hidden"
            aria-label="Toggle navigation"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
            </svg>
          </button>
          <Link href={portalHome} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-500 text-xs font-black text-navy-950">CC</span>
            <span className="hidden text-sm font-extrabold sm:block">{portalName}</span>
          </Link>
          {tenantName && (
            <span className="hidden rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold md:block">
              {tenantName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-xs font-bold leading-tight">{userName}</p>
            <p className="text-[11px] capitalize leading-tight text-navy-100">{userRole.replace(/_/g, " ")}</p>
          </div>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold-500 text-xs font-black text-navy-950">
            {userName.split(" ").map((p) => p[0]).slice(0, 2).join("")}
          </span>
          <button
            type="button"
            onClick={logout}
            disabled={signingOut}
            className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold hover:bg-white/10 disabled:opacity-60"
          >
            {signingOut ? "…" : "Sign out"}
          </button>
        </div>
      </header>

      <div className="flex">
        {/* Sidebar */}
        <aside
          className={`fixed inset-y-14 left-0 z-30 w-60 transform border-r border-slate-200 bg-white transition-transform md:static md:z-0 md:translate-x-0 ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <nav className="space-y-1 p-3">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`block rounded-lg px-3.5 py-2.5 text-sm font-semibold transition ${
                  isActive(item.href)
                    ? "bg-navy-900 text-white"
                    : "text-slate-600 hover:bg-navy-50 hover:text-navy-900"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mx-3 mt-4 rounded-xl bg-navy-50 p-3.5 text-[11px] leading-relaxed text-slate-600">
            Signed in as <span className="font-bold text-navy-900">{userName}</span>
            {tenantName ? (
              <>
                {" "}· workspace <span className="font-bold text-navy-900">{tenantName}</span>. Data is isolated
                per church workspace.
              </>
            ) : (
              " · platform-level access across all church workspaces."
            )}
          </div>
        </aside>

        {/* Content */}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8" onClick={() => open && setOpen(false)}>
          {children}
        </main>
      </div>
    </div>
  );
}
