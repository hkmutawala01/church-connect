import { MapPin } from 'lucide-react';
import { resolvePublicTenant } from '@/lib/tenant';
import { Card } from '@church-connect/ui';

export const metadata = { title: 'Branches' };

export default async function BranchesPage() {
  const tenant = await resolvePublicTenant();
  const branches = tenant.info?.branches ?? [];

  return (
    <div className="max-w-5xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Our branches</h1>
      <p className="mt-2 text-[var(--cc-text-muted)]">
        One family gathering across the city.
      </p>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {branches.map((branch) => (
          <Card key={branch.id} className="p-6">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-heading text-xl font-semibold text-brand">{branch.name}</h2>
                <p className="mt-1 text-sm text-[var(--cc-text-muted)] flex items-center gap-1.5">
                  <MapPin size={14} /> {branch.location ?? '—'}
                </p>
              </div>
              {branch.isMain ? (
                <span className="text-xs font-semibold text-accent uppercase tracking-wide">Main</span>
              ) : null}
            </div>
          </Card>
        ))}
        {branches.length === 0 ? (
          <p className="text-[var(--cc-text-muted)]">Branch information will be published soon.</p>
        ) : null}
      </div>
    </div>
  );
}
