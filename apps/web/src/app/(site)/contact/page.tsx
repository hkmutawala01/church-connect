import { Mail, Phone, MapPin } from 'lucide-react';
import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { Card } from '@church-connect/ui';

export const metadata = { title: 'Contact' };

export default async function ContactPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);

  return (
    <div className="max-w-3xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Contact us</h1>
      <p className="mt-2 text-[var(--cc-text-muted)]">
        We would love to hear from you, pray with you, or help you plan a visit.
      </p>
      <Card className="mt-8 p-8">
        <ul className="space-y-5 text-sm">
          <li className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-brand/10 text-brand flex items-center justify-center"><Mail size={18} /></span>
            <div>
              <p className="font-semibold text-[var(--cc-text)]">Email</p>
              <p className="text-[var(--cc-text-muted)]">{settings.contactEmail ?? '—'}</p>
            </div>
          </li>
          <li className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-brand/10 text-brand flex items-center justify-center"><Phone size={18} /></span>
            <div>
              <p className="font-semibold text-[var(--cc-text)]">Phone</p>
              <p className="text-[var(--cc-text-muted)]">{settings.contactPhone ?? '—'}</p>
            </div>
          </li>
          <li className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-brand/10 text-brand flex items-center justify-center"><MapPin size={18} /></span>
            <div>
              <p className="font-semibold text-[var(--cc-text)]">Address</p>
              <p className="text-[var(--cc-text-muted)]">{settings.address ?? '—'}</p>
            </div>
          </li>
        </ul>
      </Card>
    </div>
  );
}
