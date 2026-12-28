'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Archive,
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardList,
  FileText,
  GraduationCap,
  HandHeart,
  HeartHandshake,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Music4,
  Receipt,
  Settings,
  ShieldCheck,
  Sun,
  Ticket,
  UserCog,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';

export interface PortalNavItem {
  href: string;
  label: string;
  icon: string;
  /** Sub-badge (e.g. module status) — unused for now. */
  hint?: string;
}

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  giving: Wallet,
  finance: Receipt,
  members: Users,
  users: Users,
  staff: UserCog,
  archive: Archive,
  attendance: ClipboardList,
  events: CalendarDays,
  pastoral: HeartHandshake,
  prayer: MessageSquare,
  children: ShieldCheck,
  media: Music4,
  worship: Music4,
  discipleship: GraduationCap,
  reports: BarChart3,
  export: FileText,
  settings: Settings,
  tenants: Building2,
  tickets: Ticket,
  welfare: HandHeart,
};

export function PortalShell({
  variant,
  portalTitle,
  tenantName,
  userName,
  userEmail,
  nav,
  children,
}: {
  /** 'admin' | 'pastor' | 'platform' — drives accent styling. */
  variant: 'admin' | 'pastor' | 'platform';
  portalTitle: string;
  tenantName: string | null;
  userName: string;
  userEmail: string;
  nav: PortalNavItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const saved = window.localStorage.getItem('cc-theme');
    if (saved === 'dark') {
      document.documentElement.dataset.theme = 'dark';
      setTheme('dark');
    }
  }, []);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem('cc-theme', next);
  }

  async function logout() {
    await fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.push('/login');
    router.refresh();
  }

  const accentBg =
    variant === 'platform' ? 'bg-[#0f172a]' : 'bg-brand';
  const accentText = variant === 'platform' ? 'text-amber-300' : 'text-accent';

  const sidebar = (
    <div className="flex flex-col h-full">
      <div className={`${accentBg} text-white px-5 py-5`}>
        <p className={`text-[11px] uppercase tracking-widest ${accentText} font-semibold`}>
          {portalTitle}
        </p>
        <p className="font-heading text-lg font-semibold leading-tight mt-1">
          {tenantName ?? 'Church Connect'}
        </p>
      </div>
      <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5">
        {nav.map((item) => {
          const Icon = ICONS[item.icon] ?? LayoutDashboard;
          const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={`relative flex items-center gap-3 px-3 py-2 rounded-[var(--cc-radius)] text-sm transition ${
                active
                  ? 'bg-brand/10 text-brand font-medium'
                  : 'text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-muted)]'
              }`}
            >
              {active ? (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-accent" aria-hidden="true" />
              ) : null}
              <Icon size={17} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-[var(--cc-border)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--cc-text)] truncate">{userName}</p>
            <p className="text-xs text-[var(--cc-text-subtle)] truncate">{userEmail}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-[var(--cc-radius-sm)] text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-muted)] hover:text-brand transition"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <Link
              href="/account/security"
              title="Account security (two-factor authentication)"
              className="p-2 rounded-[var(--cc-radius-sm)] text-[var(--cc-text-muted)] hover:bg-[var(--cc-surface-muted)] hover:text-brand transition"
            >
              <KeyRound size={16} />
            </Link>
            <button
              onClick={logout}
              title="Sign out"
              className="p-2 rounded-[var(--cc-radius-sm)] text-[var(--cc-text-muted)] hover:bg-[var(--cc-danger-bg)] hover:text-[var(--cc-danger)] transition"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--cc-bg)]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block fixed inset-y-0 left-0 w-64 bg-[var(--cc-surface)] border-r border-[var(--cc-border)]">
        {sidebar}
      </aside>

      {/* Mobile top bar */}
      <div className="lg:hidden sticky top-0 z-40 bg-[var(--cc-surface)] border-b border-[var(--cc-border)] flex items-center justify-between px-4 py-3">
        <button onClick={() => setOpen(true)} className="p-1.5 text-[var(--cc-text-muted)]" aria-label="Open menu">
          <Menu size={20} />
        </button>
        <p className="font-heading font-semibold">{tenantName ?? 'Church Connect'}</p>
        <div className="w-8" />
      </div>

      {/* Mobile drawer */}
      {open ? (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="relative w-72 bg-[var(--cc-surface)] shadow-xl">
            <button
              onClick={() => setOpen(false)}
              className="absolute top-4 right-3 p-1 text-[var(--cc-text-muted)]"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">{children}</main>
      </div>
    </div>
  );
}
