import type { ReactNode } from 'react';

/**
 * Dependency-free SVG charts, server-renderable (no client JS).
 *
 * Styling follows the showcase design language: navy brand, warm gold
 * accents, soft grid lines. Colours come from the design tokens so tenant
 * branding flows through automatically.
 */

const NAVY = 'var(--tenant-primary, #14213d)';
const GOLD = 'var(--tenant-accent, #fca311)';
const MUTED = 'var(--cc-text-subtle, #8a93a6)';
const LINE = 'var(--cc-border, #e4e7ee)';

/** Series palette derived from brand + gold + status hues. */
export const SERIES = [NAVY, GOLD, '#2f6fed', '#16a34a', '#9333ea', '#0d9488'];

function niceMax(value: number): number {
  if (value <= 0) return 10;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = magnitude / 2;
  return Math.ceil(value / step) * step;
}

export interface LineSeries {
  label: string;
  color: string;
  points: number[];
}

/**
 * Multi-series line chart with area fill, horizontal grid and axis labels.
 * `labels` aligns with the points of every series.
 */
export function LineChart({
  series,
  labels,
  height = 220,
  formatValue = (v: number) => String(v),
}: {
  series: LineSeries[];
  labels: string[];
  height?: number;
  formatValue?: (v: number) => string;
}) {
  const width = 640;
  const padL = 46;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allValues = series.flatMap((s) => s.points);
  const max = niceMax(Math.max(1, ...allValues));
  const n = Math.max(labels.length, 2);
  const x = (i: number) => padL + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => padT + innerH - (v / max) * innerH;

  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={series.map((s) => s.label).join(', ')}>
      {gridValues.map((v) => (
        <g key={v}>
          <line x1={padL} x2={width - padR} y1={y(v)} y2={y(v)} stroke={LINE} strokeWidth="1" />
          <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="10" fill={MUTED}>
            {formatValue(v)}
          </text>
        </g>
      ))}
      {labels.map((label, i) =>
        i % Math.ceil(n / 8) === 0 || i === n - 1 ? (
          <text key={`${label}-${i}`} x={x(i)} y={height - 8} textAnchor="middle" fontSize="10" fill={MUTED}>
            {label}
          </text>
        ) : null,
      )}
      {series.map((s) => {
        const path = s.points.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(v)}`).join(' ');
        const area = `${path} L ${x(s.points.length - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`;
        return (
          <g key={s.label}>
            <path d={area} fill={s.color} opacity="0.08" />
            <path d={path} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {s.points.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="#fff" stroke={s.color} strokeWidth="2" />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5 text-xs text-[var(--cc-text-muted)]">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

/**
 * Donut chart with a total in the centre and a legend beside it.
 * `segments` percentages should sum to ~100.
 */
export function DonutChart({
  segments,
  centerLabel,
  centerValue,
  size = 190,
}: {
  segments: { label: string; value: number; pct: number; color: string }[];
  centerLabel: string;
  centerValue: string;
  size?: number;
}) {
  const stroke = 26;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={centerLabel}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={LINE} strokeWidth={stroke} />
        {segments.map((seg) => {
          const fraction = seg.value / total;
          const dash = fraction * circumference;
          const el = (
            <circle
              key={seg.label}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={stroke}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += dash;
          return el;
        })}
        <text x={size / 2} y={size / 2 - 6} textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--cc-text)">
          {centerValue}
        </text>
        <text x={size / 2} y={size / 2 + 14} textAnchor="middle" fontSize="11" fill={MUTED}>
          {centerLabel}
        </text>
      </svg>
      <ul className="space-y-2.5 min-w-[140px]">
        {segments.map((seg) => (
          <li key={seg.label} className="flex items-center justify-between gap-4 text-sm">
            <span className="inline-flex items-center gap-2 text-[var(--cc-text-muted)]">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: seg.color }} />
              {seg.label}
            </span>
            <span className="font-semibold tabular-nums text-[var(--cc-text)]">{seg.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bar list (ministry engagement). */
export function BarList({
  items,
  formatValue = (v: number) => `${v}%`,
}: {
  items: { label: string; value: number; hint?: ReactNode }[];
  formatValue?: (v: number) => string;
}) {
  return (
    <ul className="space-y-4">
      {items.map((item, i) => (
        <li key={item.label}>
          <div className="flex items-center justify-between text-sm mb-1.5">
            <span className="font-medium text-[var(--cc-text)]">{item.label}</span>
            <span className="tabular-nums text-[var(--cc-text-muted)]">
              {item.hint ?? formatValue(item.value)}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[var(--cc-surface-muted)] overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.min(100, item.value)}%`, background: SERIES[i % SERIES.length] }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Circular health score ring with a status label. */
export function HealthRing({ score, label, size = 150 }: { score: number; label: string; size?: number }) {
  const stroke = 13;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (Math.min(100, Math.max(0, score)) / 100) * circumference;
  const color = score >= 70 ? 'var(--cc-success, #15803d)' : score >= 45 ? GOLD : 'var(--cc-danger, #b91c1c)';

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Church health ${score}%`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={LINE} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${dash} ${circumference - dash}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text x={size / 2} y={size / 2 + 2} textAnchor="middle" fontSize="30" fontWeight="800" fill="var(--cc-text)">
          {score}
        </text>
        <text x={size / 2} y={size / 2 + 24} textAnchor="middle" fontSize="12" fill={MUTED}>
          %
        </text>
      </svg>
      <p className="mt-2 text-sm font-semibold" style={{ color }}>
        {label}
      </p>
    </div>
  );
}

/** Compact KPI delta chip: ▲ +12% / ▼ -3%. */
export function Delta({ pct }: { pct: number | null }) {
  if (pct == null) return null;
  const up = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
        up ? 'text-[var(--cc-success)]' : 'text-[var(--cc-danger)]'
      }`}
    >
      {up ? '▲' : '▼'} {Math.abs(pct)}%
    </span>
  );
}
