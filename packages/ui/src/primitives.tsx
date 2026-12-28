import type { ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variantClasses: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:opacity-90 shadow-sm',
  secondary: 'bg-brand-2 text-white hover:opacity-90',
  outline: 'border border-brand text-brand bg-white hover:bg-brand/5',
  ghost: 'text-brand hover:bg-brand/5',
  danger: 'bg-red-700 text-white hover:bg-red-800',
};

const sizeClasses: Record<Size, string> = {
  sm: 'text-xs px-3 py-1.5',
  md: 'text-sm px-4 py-2',
  lg: 'text-base px-6 py-3',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  block?: boolean;
}

export function Button({ variant = 'primary', size = 'md', block, className = '', ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-[var(--cc-radius)] font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${block ? 'w-full' : ''} ${className}`}
    />
  );
}

export interface LinkButtonProps {
  href: string;
  children: ReactNode;
  variant?: Variant;
  size?: Size;
  className?: string;
}

export function buttonClasses(variant: Variant = 'primary', size: Size = 'md'): string {
  return `inline-flex items-center justify-center gap-2 rounded-[var(--cc-radius)] font-medium transition ${variantClasses[variant]} ${sizeClasses[size]}`;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`cc-card bg-[var(--cc-surface)] border border-[var(--cc-border)]/90 rounded-[var(--cc-radius-lg)] shadow-[var(--cc-shadow-sm)] hover:border-brand/20 ${className}`}>
      {children}
    </div>
  );
}

export function CardHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3 border-b border-[var(--cc-border)]">
      <div>
        <h3 className="font-semibold text-[var(--cc-text)]">{title}</h3>
        {description ? <p className="text-sm text-[var(--cc-text-muted)] mt-0.5">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand';

const toneClasses: Record<BadgeTone, string> = {
  success: 'bg-[var(--cc-success-bg)] text-[var(--cc-success)]',
  warning: 'bg-[var(--cc-warning-bg)] text-[var(--cc-warning)]',
  danger: 'bg-[var(--cc-danger-bg)] text-[var(--cc-danger)]',
  info: 'bg-[var(--cc-info-bg)] text-[var(--cc-info)]',
  neutral: 'bg-[var(--cc-surface-muted)] text-[var(--cc-text-muted)]',
  brand: 'bg-brand/10 text-brand',
};

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${toneClasses[tone]}`}>
      {children}
    </span>
  );
}

export function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'active':
    case 'member':
    case 'completed':
    case 'published':
      return 'success';
    case 'pending':
    case 'trialing':
    case 'regular_attender':
    case 'visitor':
    case 'scheduled':
      return 'warning';
    case 'suspended':
    case 'inactive':
    case 'past_due':
    case 'cancelled':
      return 'danger';
    case 'transferred':
      return 'info';
    default:
      return 'neutral';
  }
}

export type StatTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'purple';

const statIconTileClasses: Record<StatTone, string> = {
  brand: 'bg-gradient-to-br from-brand to-brand-2 text-white shadow-sm ring-4 ring-brand/10',
  success: 'bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-sm ring-4 ring-emerald-500/10',
  warning: 'bg-gradient-to-br from-amber-400 to-amber-500 text-white shadow-sm ring-4 ring-amber-500/15',
  danger: 'bg-gradient-to-br from-rose-500 to-rose-600 text-white shadow-sm ring-4 ring-rose-500/10',
  info: 'bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-sm ring-4 ring-blue-500/10',
  purple: 'bg-gradient-to-br from-violet-500 to-violet-600 text-white shadow-sm ring-4 ring-violet-500/10',
};

const statSurfaceBorderClasses: Record<StatTone, string> = {
  brand: 'hover:border-brand/35',
  success: 'hover:border-emerald-500/40',
  warning: 'hover:border-amber-500/45',
  danger: 'hover:border-rose-500/40',
  info: 'hover:border-blue-500/40',
  purple: 'hover:border-violet-500/40',
};

const statAccentBarClasses: Record<StatTone, string> = {
  brand: 'from-brand to-brand-2',
  success: 'from-emerald-400 to-emerald-600',
  warning: 'from-amber-400 to-amber-500',
  danger: 'from-rose-400 to-rose-600',
  info: 'from-blue-400 to-blue-600',
  purple: 'from-violet-400 to-violet-600',
};

const statSolidClasses: Record<StatTone, string> = {
  brand: 'bg-gradient-to-br from-brand via-brand to-brand-2 text-white ring-1 ring-white/10',
  success: 'bg-gradient-to-br from-emerald-500 via-emerald-500 to-teal-600 text-white ring-1 ring-white/10',
  warning: 'bg-gradient-to-br from-amber-500 via-amber-500 to-orange-500 text-white ring-1 ring-white/10',
  danger: 'bg-gradient-to-br from-rose-500 via-rose-500 to-red-600 text-white ring-1 ring-white/10',
  info: 'bg-gradient-to-br from-blue-500 via-blue-500 to-indigo-600 text-white ring-1 ring-white/10',
  purple: 'bg-gradient-to-br from-violet-500 via-violet-500 to-purple-700 text-white ring-1 ring-white/10',
};

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone,
  variant = 'surface',
}: {
  label: string;
  value: ReactNode;
  /** Subtle line under the value — text or a delta chip. */
  hint?: ReactNode;
  icon?: ReactNode;
  /** Optional semantic color accent for the icon badge or solid card background. */
  tone?: StatTone;
  /** 'surface' (default, white/dark card) or 'solid' (high-emphasis colored KPI card). */
  variant?: 'surface' | 'solid';
}) {
  if (variant === 'solid') {
    const resolvedTone = tone ?? 'brand';
    return (
      <div className={`cc-stat group rounded-[var(--cc-radius-lg)] p-5 shadow-[var(--cc-shadow)] ${statSolidClasses[resolvedTone]}`}>
        <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/10" aria-hidden="true" />
        <div className="relative flex items-center gap-4">
          {icon ? (
            <span className="cc-stat-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white backdrop-blur-sm">
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/85 truncate">{label}</p>
            <div className="mt-1 flex items-baseline gap-2">
              <p className="text-2xl font-bold tracking-tight text-white tabular-nums">{value}</p>
              {hint ? <span className="text-xs text-white/80">{hint}</span> : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (tone) {
    return (
      <div className={`cc-stat group bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius-lg)] p-5 shadow-[var(--cc-shadow-sm)] ${statSurfaceBorderClasses[tone]}`}>
        <span className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r opacity-75 group-hover:opacity-100 transition-opacity ${statAccentBarClasses[tone]}`} aria-hidden="true" />
        <div className="flex items-center gap-4">
          {icon ? (
            <span className={`cc-stat-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${statIconTileClasses[tone]}`}>
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--cc-text-muted)] truncate">{label}</p>
            <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
              <p className="text-2xl font-bold tracking-tight text-[var(--cc-text)] tabular-nums">{value}</p>
              {hint ? <span className="text-xs text-[var(--cc-text-subtle)]">{hint}</span> : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cc-stat group bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius-lg)] p-5 shadow-[var(--cc-shadow-sm)] hover:border-brand/30">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-[var(--cc-text-muted)]">{label}</p>
        {icon ? <span className="cc-stat-icon text-brand">{icon}</span> : null}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <p className="text-3xl font-semibold tracking-tight text-[var(--cc-text)] tabular-nums">{value}</p>
        {hint ? <span className="text-xs text-[var(--cc-text-subtle)]">{hint}</span> : null}
      </div>
    </div>
  );
}

export function HeroBanner({
  title,
  description,
  actions,
  meta,
}: {
  title: string;
  description?: string;
  /** Quick-action pills rendered on the right side of the banner. */
  actions?: ReactNode;
  /** Optional status/summary strip rendered along the bottom of the banner. */
  meta?: ReactNode;
}) {
  return (
    <div className="cc-hero rounded-[var(--cc-radius-lg)] bg-gradient-to-r from-brand via-brand to-brand-2 text-white p-6 shadow-[var(--cc-shadow)] ring-1 ring-white/10 mb-6">
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description ? <p className="text-sm text-white/80 mt-1">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {meta ? (
        <div className="relative mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/90">
          {meta}
        </div>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      {icon ? (
        <div className="w-12 h-12 rounded-full bg-[var(--cc-surface-muted)] flex items-center justify-center text-[var(--cc-text-muted)] mb-4">
          {icon}
        </div>
      ) : null}
      <h3 className="font-semibold text-[var(--cc-text)]">{title}</h3>
      {description ? <p className="text-sm text-[var(--cc-text-muted)] mt-1 max-w-md">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--cc-text)]">{title}</h1>
        {description ? <p className="text-sm text-[var(--cc-text-muted)] mt-1">{description}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Avatar({ name, size = 36, src }: { name: string; size?: number; src?: string | null }) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        className="inline-block rounded-full object-cover shrink-0 border border-[var(--cc-border)] bg-[var(--cc-surface-muted)]"
        style={{ width: size, height: size }}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
  return (
    <span
      className="inline-flex items-center justify-center rounded-full bg-brand/10 text-brand font-semibold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {initials || '?'}
    </span>
  );
}
