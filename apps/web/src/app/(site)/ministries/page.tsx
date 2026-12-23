import { createApiClient } from '@church-connect/api-client';
import { resolvePublicTenant } from '@/lib/tenant';
import { API_INTERNAL_URL } from '@/lib/api';

export const metadata = { title: 'Ministries' };

export default async function MinistriesPage() {
  const tenant = await resolvePublicTenant();
  let items: { id: string; name: string; description: string | null; category: string | null }[] = [];
  if (tenant.info) {
    try {
      const client = createApiClient({
        baseUrl: API_INTERNAL_URL,
        fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
      });
      const result = await client.public.tenantMinistries(tenant.slug);
      items = result.items;
    } catch {
      items = [];
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Ministries</h1>
      <p className="mt-3 max-w-2xl text-[var(--cc-text-muted)]">
        Find your place to serve and belong. Each ministry is led by a team that would love to welcome you.
      </p>

      {items.length === 0 ? (
        <p className="mt-8 text-[var(--cc-text-muted)]">Ministry details are coming soon — check back shortly.</p>
      ) : (
        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          {items.map((m) => (
            <div key={m.id} className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6">
              {m.category ? (
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--tenant-accent)' }}>
                  {m.category}
                </p>
              ) : null}
              <p className="mt-1 font-heading text-lg font-semibold">{m.name}</p>
              <p className="mt-2 text-sm text-[var(--cc-text-muted)]">{m.description ?? 'Talk to us to learn more and get involved.'}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
