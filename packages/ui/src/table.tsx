import type { ReactNode } from 'react';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  className?: string;
}

/**
 * Presentational data table (server-component safe). Pages compose search
 * and pagination around it; interactivity lives in client wrappers.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
}) {
  if (rows.length === 0) {
    return <>{empty ?? <p className="text-sm text-[var(--cc-text-muted)] py-8 text-center">No records yet.</p>}</>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-[var(--cc-text-subtle)] border-b border-[var(--cc-border)]">
            {columns.map((col) => (
              <th key={col.key} className={`px-5 py-3 font-medium ${col.className ?? ''}`}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-[var(--cc-border)] last:border-0 hover:bg-[var(--cc-surface-muted)]/50 transition">
              {columns.map((col) => (
                <td key={col.key} className={`px-5 py-3.5 align-middle ${col.className ?? ''}`}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, basePath }: { page: number; pageSize: number; total: number; basePath: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const make = (p: number) => `${basePath}${basePath.includes('?') ? '&' : '?'}page=${p}`;
  return (
    <div className="flex items-center justify-between px-5 py-3 text-sm text-[var(--cc-text-muted)] border-t border-[var(--cc-border)]">
      <span>
        Page {page} of {pages} · {total} records
      </span>
      <div className="flex gap-2">
        {page > 1 ? (
          <a href={make(page - 1)} className="px-3 py-1 rounded border border-[var(--cc-border)] hover:bg-[var(--cc-surface-muted)]">
            Previous
          </a>
        ) : null}
        {page < pages ? (
          <a href={make(page + 1)} className="px-3 py-1 rounded border border-[var(--cc-border)] hover:bg-[var(--cc-surface-muted)]">
            Next
          </a>
        ) : null}
      </div>
    </div>
  );
}
