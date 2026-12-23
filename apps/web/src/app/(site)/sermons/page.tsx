import { CalendarDays, Music4, Play } from 'lucide-react';
import { resolvePublicTenant } from '@/lib/tenant';
import { Card, EmptyState } from '@church-connect/ui';

export const metadata = { title: 'Sermons' };

interface PublicSermon {
  id: string;
  title: string;
  description: string | null;
  scriptureRef: string | null;
  preachedAt: string;
  speakerName: string | null;
  audioMediaId: string | null;
  audioUrl: string | null;
}

export default async function PublicSermonsPage() {
  const tenant = await resolvePublicTenant();

  let sermons: PublicSermon[] = [];
  try {
    const { createApiClient } = await import('@church-connect/api-client');
    const client = createApiClient({
      baseUrl: process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000/v1',
      fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    });
    const result = await client.request<{ items: PublicSermon[] }>(`/public/tenant/${tenant.slug}/sermons`);
    sermons = result.items;
  } catch {
    sermons = [];
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Sermon archive</h1>
      <p className="mt-2 text-[var(--cc-text-muted)]">
        Listen again to the Word ministered at {tenant.info?.tenant.name ?? 'our church'}.
      </p>

      <div className="mt-8 space-y-4">
        {sermons.map((sermon) => (
          <Card key={sermon.id} className="p-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-brand/10 text-brand flex items-center justify-center shrink-0">
                {sermon.audioMediaId ? <Play size={20} /> : <Music4 size={20} />}
              </div>
              <div className="min-w-0">
                <h2 className="font-heading text-lg font-semibold text-brand">{sermon.title}</h2>
                <p className="text-sm text-[var(--cc-text-muted)] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="flex items-center gap-1">
                    <CalendarDays size={13} />
                    {new Date(sermon.preachedAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' })}
                  </span>
                  {sermon.speakerName ? <span>{sermon.speakerName}</span> : null}
                  {sermon.scriptureRef ? <span className="text-accent font-medium">{sermon.scriptureRef}</span> : null}
                </p>
                {sermon.description ? (
                  <p className="text-sm text-[var(--cc-text-muted)] mt-2">{sermon.description}</p>
                ) : null}
                {sermon.audioMediaId ? (
                  <audio controls preload="none" className="mt-3 w-full max-w-md" src={`/api/v1/media/${sermon.audioMediaId}/stream`} />
                ) : null}
              </div>
            </div>
          </Card>
        ))}
        {sermons.length === 0 ? (
          <EmptyState
            icon={<Music4 size={22} />}
            title="No published sermons yet"
            description="Recordings will appear here after they are published."
          />
        ) : null}
      </div>
    </div>
  );
}
