"use client";

import { useEffect, useState } from "react";
import { shortDate } from "@/lib/format";

interface Sermon {
  id: number;
  title: string;
  series: string;
  preacher: string;
  scripture: string;
  summary: string;
  preached_at: string;
}

export default function SermonsPage() {
  const [sermons, setSermons] = useState<Sermon[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState("");
  const [series, setSeries] = useState("");
  const [preacher, setPreacher] = useState("");
  const [scripture, setScripture] = useState("");
  const [summary, setSummary] = useState("");
  const [preachedAt, setPreachedAt] = useState(new Date().toISOString().slice(0, 10));

  async function load() {
    try {
      const res = await fetch("/api/pastor/sermons");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else setSermons(d.sermons);
    } catch {
      setError("Could not load sermons. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addSermon(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await fetch("/api/pastor/sermons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, series, preacher, scripture, summary, preachedAt }),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) {
        setFormError(d?.error || "Could not add sermon.");
      } else {
        setOk("Sermon published to the public site.");
        setTitle(""); setSeries(""); setScripture(""); setSummary(""); setPreacher("");
        setShowForm(false);
        await load();
      }
    } catch {
      setFormError("Could not add sermon. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">Sermon archive</h1>
          <p className="text-sm text-slate-600">The ministry of the Word — published to the public site.</p>
        </div>
        <button type="button" onClick={() => setShowForm(!showForm)} className="rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-navy-800">
          {showForm ? "Close" : "+ Add sermon"}
        </button>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}
      {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-700">{ok}</div>}

      {showForm && (
        <form onSubmit={addSermon} className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="font-bold text-navy-900">New sermon</p>
          {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title *" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input value={series} onChange={(e) => setSeries(e.target.value)} placeholder="Series" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input value={preacher} onChange={(e) => setPreacher(e.target.value)} placeholder="Preacher" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input value={scripture} onChange={(e) => setScripture(e.target.value)} placeholder="Scripture (e.g. John 3:16)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input type="date" value={preachedAt} onChange={(e) => setPreachedAt(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="One-line summary" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <button type="submit" disabled={busy} className="rounded-lg bg-gold-500 px-4 py-2 text-sm font-bold text-navy-950 hover:bg-gold-400 disabled:opacity-60 sm:col-span-3">
              {busy ? "Publishing…" : "Publish sermon"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Date</th>
              <th className="px-5 py-2.5">Title</th>
              <th className="px-5 py-2.5">Series</th>
              <th className="px-5 py-2.5">Preacher</th>
              <th className="px-5 py-2.5">Scripture</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(sermons ?? []).map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-5 py-2.5 text-slate-500">{shortDate(s.preached_at)}</td>
                <td className="px-5 py-2.5 font-semibold text-navy-900">{s.title}<span className="block text-xs font-normal text-slate-500">{s.summary}</span></td>
                <td className="px-5 py-2.5 text-slate-600">{s.series || "—"}</td>
                <td className="px-5 py-2.5 text-slate-600">{s.preacher}</td>
                <td className="px-5 py-2.5 text-slate-500">{s.scripture || "—"}</td>
              </tr>
            ))}
            {sermons && sermons.length === 0 && (
              <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-400">No sermons yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
