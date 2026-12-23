import Link from "next/link";
import { getDB } from "@/lib/db";
import GivingForm from "@/components/GivingForm";
import ContactForm from "@/components/ContactForm";
import { kes, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface Row {
  [k: string]: unknown;
}

export default function HomePage() {
  const db = getDB();
  const tenant = db.prepare("SELECT * FROM tenants WHERE slug = 'hkm'").get() as Row;
  const services = db.prepare("SELECT title, day_of_week, start_time FROM services WHERE tenant_id = ? ORDER BY id").all(tenant.id) as Row[];
  const events = db
    .prepare("SELECT title, starts_at, location, description FROM events WHERE tenant_id = ? AND starts_at >= date('now') ORDER BY starts_at LIMIT 3")
    .all(tenant.id) as Row[];
  const sermons = db
    .prepare("SELECT title, series, preacher, scripture, summary, preached_at FROM sermons WHERE tenant_id = ? ORDER BY preached_at DESC LIMIT 3")
    .all(tenant.id) as Row[];
  const announcements = db
    .prepare("SELECT title, body, published_at FROM announcements WHERE tenant_id = ? ORDER BY published_at DESC LIMIT 3")
    .all(tenant.id) as Row[];
  const funds = db.prepare("SELECT name, description FROM funds WHERE tenant_id = ? ORDER BY id").all(tenant.id) as Row[];
  const memberCount = (
    db.prepare("SELECT COUNT(*) AS c FROM members WHERE tenant_id = ? AND status IN ('member','regular')").get(tenant.id) as { c: number }
  ).c;
  const groupCount = (db.prepare("SELECT COUNT(*) AS c FROM groups WHERE tenant_id = ?").get(tenant.id) as { c: number }).c;

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-navy-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-sm font-black text-gold-400">CC</span>
            <span>
              <span className="block text-sm font-extrabold text-navy-900">{String(tenant.name)}</span>
              <span className="block text-[11px] font-medium text-slate-500">Powered by Church Connect</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-semibold text-slate-600 md:flex">
            <a href="#about" className="hover:text-navy-900">About</a>
            <a href="#services" className="hover:text-navy-900">Services</a>
            <a href="#events" className="hover:text-navy-900">Events</a>
            <a href="#sermons" className="hover:text-navy-900">Sermons</a>
            <a href="#giving" className="hover:text-navy-900">Giving</a>
          </nav>
          <Link
            href="/login"
            className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-navy-800"
          >
            Sign in
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-navy-900 text-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              "radial-gradient(circle at 15% 25%, #2a568c 0, transparent 45%), radial-gradient(circle at 85% 75%, #c9a227 0, transparent 42%)",
          }}
        />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-20 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="mb-3 inline-block rounded-full border border-gold-500/40 bg-gold-500/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-gold-400">
              Welcome home
            </p>
            <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl">
              A church after God&apos;s heart, in the heart of <span className="text-gold-400">Nairobi</span>.
            </h1>
            <p className="mt-5 max-w-lg text-navy-100">
              {String(tenant.name)} is a family of believers passionate about worship, the Word, and serving our city.
              Whether you are visiting for the first time or making this your home — there is a place for you.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#giving" className="rounded-lg bg-gold-500 px-5 py-3 text-sm font-bold text-navy-950 transition hover:bg-gold-400">
                Give online
              </a>
              <a href="#services" className="rounded-lg border border-white/30 px-5 py-3 text-sm font-bold text-white transition hover:bg-white/10">
                Plan your visit
              </a>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
              <p className="text-3xl font-extrabold text-gold-400">{memberCount}+</p>
              <p className="mt-1 text-sm text-navy-100">Members &amp; regular worshippers</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
              <p className="text-3xl font-extrabold text-gold-400">{groupCount}</p>
              <p className="mt-1 text-sm text-navy-100">Ministries &amp; departments</p>
            </div>
            <div className="col-span-2 rounded-2xl border border-white/10 bg-white/5 p-6">
              <p className="text-xs font-bold uppercase tracking-wider text-gold-400">This Sunday</p>
              <p className="mt-1 text-lg font-bold">Celebration Service · 9:00 AM</p>
              <p className="text-sm text-navy-100">Main Sanctuary — worship, the Word and Holy Communion.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Announcements */}
      {announcements.length > 0 && (
        <section className="border-b border-slate-100 bg-gold-100/60">
          <div className="mx-auto max-w-6xl px-4 py-4">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0 rounded-md bg-gold-500 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-navy-950">
                Notice
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-navy-900">{String(announcements[0].title)}</p>
                <p className="text-xs text-slate-600">{String(announcements[0].body)}</p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* About */}
      <section id="about" className="mx-auto max-w-6xl px-4 py-16">
        <div className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-1">
            <h2 className="text-2xl font-extrabold text-navy-900">Who we are</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              We are a Christ-centred community in {String(tenant.city)}, {String(tenant.country)} — making disciples,
              raising leaders and serving our neighbourhood with the love of Jesus. From Sunday worship to midweek
              prayer, youth ministry to community outreach, every person matters.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
            {[
              ["Worship", "Passionate, Spirit-led praise across generations and languages."],
              ["The Word", "Faithful, practical Bible teaching for daily life."],
              ["Community", "Small groups, families and ministries that carry each other."],
              ["Outreach", "Missions, welfare and city-serving projects every quarter."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <p className="font-bold text-navy-900">{t}</p>
                <p className="mt-1 text-sm text-slate-600">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Services */}
      <section id="services" className="bg-navy-50 py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-extrabold text-navy-900">Service times</h2>
          <p className="mt-1 text-sm text-slate-600">Join us — come as you are.</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {services.map((s) => (
              <div key={String(s.title)} className="rounded-xl border border-navy-100 bg-white p-6">
                <p className="text-xs font-bold uppercase tracking-wider text-gold-500">{String(s.day_of_week)}</p>
                <p className="mt-1 text-lg font-bold text-navy-900">{String(s.title)}</p>
                <p className="mt-1 text-2xl font-extrabold text-navy-700">{String(s.start_time)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Events */}
      <section id="events" className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-2xl font-extrabold text-navy-900">Upcoming events</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {events.map((ev) => (
            <div key={String(ev.title)} className="flex flex-col rounded-xl border border-slate-200 p-6">
              <p className="text-xs font-bold uppercase tracking-wider text-gold-500">{shortDate(String(ev.starts_at))}</p>
              <p className="mt-1 font-bold text-navy-900">{String(ev.title)}</p>
              <p className="mt-1 text-sm text-slate-600 flex-1">{String(ev.description)}</p>
              <p className="mt-3 text-xs font-semibold text-slate-500">📍 {String(ev.location)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Sermons */}
      <section id="sermons" className="bg-slate-50 py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-extrabold text-navy-900">Recent sermons</h2>
          <div className="mt-6 space-y-4">
            {sermons.map((s) => (
              <div key={String(s.title)} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gold-500">
                    {String(s.series)} · {String(s.scripture)}
                  </p>
                  <p className="mt-1 text-lg font-bold text-navy-900">{String(s.title)}</p>
                  <p className="text-sm text-slate-600">{String(s.summary)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold text-navy-700">{String(s.preacher)}</p>
                  <p className="text-xs text-slate-500">{shortDate(String(s.preached_at))}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Giving */}
      <section id="giving" className="bg-navy-900 py-16 text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-extrabold">Give &amp; sow</h2>
            <p className="mt-3 max-w-md text-navy-100">
              &quot;Each of you should give what you have decided in your heart to give.&quot; — 2 Corinthians 9:7.
              Give securely via M-Pesa or card. You will receive a confirmation reference for your records.
            </p>
            <ul className="mt-6 space-y-3">
              {funds.map((f) => (
                <li key={String(f.name)} className="rounded-lg border border-white/10 bg-white/5 px-4 py-3">
                  <p className="text-sm font-bold text-gold-400">{String(f.name)}</p>
                  <p className="text-xs text-navy-100">{String(f.description)}</p>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-xs text-navy-100">
              All amounts in {String(tenant.currency)}. Payments are processed through a simulated M-Pesa gateway in this
              demo environment.
            </p>
          </div>
          <GivingForm funds={funds.map((f) => String(f.name))} />
        </div>
      </section>

      {/* Contact */}
      <section id="contact" className="mx-auto max-w-6xl px-4 py-16">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-extrabold text-navy-900">Visit or reach out</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              We would love to meet you. Drop us a message and a member of our team will get back to you — or simply
              walk in on any service day.
            </p>
            <div className="mt-6 space-y-2 text-sm font-semibold text-navy-900">
              <p>📍 Main Sanctuary, {String(tenant.city)}, {String(tenant.country)}</p>
              <p>📞 +254 700 000 000</p>
              <p>✉️ hello@hkm.example</p>
            </div>
          </div>
          <ContactForm />
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-bold text-navy-900">{String(tenant.name)}</span> · {String(tenant.city)}, {String(tenant.country)}
          </p>
          <p>
            Built on <span className="font-semibold text-navy-700">Church Connect</span> — multi-tenant church management,
            100% open-source stack.
          </p>
        </div>
      </footer>
    </div>
  );
}
