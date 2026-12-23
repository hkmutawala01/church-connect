"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { shortDate, titleCase } from "@/lib/format";

interface PastorOverview {
  tenant: string;
  openCare: number;
  highPriority: number;
  activePrayer: number;
  answeredPrayer: number;
  upcomingCare: Array<{ id: number; category: string; summary: string; priority: string; status: string; due_date: string; member: string }>;
  recentPrayer: Array<{ id: number; title: string; body: string; status: string; created_at: string; member: string | null }>;
  recentSermons: Array<{ id: number; title: string; series: string; preacher: string; scripture: string; preached_at: string }>;
}

const STATUS_STYLES: Record<string, string> = {
  open: "bg-amber-50 text-amber-700",
  in_progress: "bg-blue-50 text-blue-700",
  closed: "bg-emerald-50 text-emerald-700",
  new: "bg-amber-50 text-amber-700",
  praying: "bg-blue-50 text-blue-700",
  answered: "bg-emerald-50 text-emerald-700",
};

export default function PastorOverviewPage() {
  const [data, setData] = useState<PastorOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/pastor/overview")
      .then(async (res) => {
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("application/json")) throw new Error();
        return res.json();
      })
      .then((d) => {
        if (d.error) setError(d.error);
        else setData(d);
      })
      .catch(() => setError("Could not load the pastor overview. Please refresh."));
  }, []);

  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>;
  if (!data) return <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Loading overview…</div>;

  const cards = [
    { label: "Open care cases", value: String(data.openCare), sub: `${data.highPriority} high priority` },
    { label: "Active prayer needs", value: String(data.activePrayer), sub: `${data.answeredPrayer} answered — praise God!` },
    { label: "Congregation", value: data.tenant, sub: "Your assigned flock" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Shepherd the flock</h1>
        <p className="text-sm text-slate-600">Care, prayer and the ministry of the Word — this week at a glance.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
            <p className="mt-1.5 text-xl font-extrabold text-navy-900">{c.value}</p>
            <p className="mt-1 text-xs text-slate-500">{c.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <p className="font-bold text-navy-900">Care needing attention</p>
            <Link href="/pastor/care" className="text-xs font-bold text-navy-700 hover:underline">Open care board →</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {data.upcomingCare.map((c) => (
              <li key={c.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-navy-900">{c.member}</p>
                  <div className="flex gap-1.5">
                    {c.priority === "high" && <span className="rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">HIGH</span>}
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLES[c.status] || "bg-slate-100"}`}>
                      {titleCase(c.status)}
                    </span>
                  </div>
                </div>
                <p className="mt-0.5 text-xs uppercase tracking-wide text-slate-400">{titleCase(c.category)}</p>
                <p className="mt-1 text-sm text-slate-600">{c.summary}</p>
              </li>
            ))}
            {data.upcomingCare.length === 0 && <li className="px-5 py-10 text-center text-sm text-slate-400">All caught up — no open cases.</li>}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <p className="font-bold text-navy-900">Prayer needs</p>
            <Link href="/pastor/prayer" className="text-xs font-bold text-navy-700 hover:underline">Prayer wall →</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {data.recentPrayer.map((p) => (
              <li key={p.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-navy-900">{p.title}</p>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLES[p.status] || "bg-slate-100"}`}>
                    {titleCase(p.status)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-400">{p.member || "Anonymous"} · {shortDate(p.created_at)}</p>
                <p className="mt-1 text-sm text-slate-600">{p.body}</p>
              </li>
            ))}
            {data.recentPrayer.length === 0 && <li className="px-5 py-10 text-center text-sm text-slate-400">No prayer requests yet.</li>}
          </ul>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <p className="font-bold text-navy-900">Recent sermons</p>
          <Link href="/pastor/sermons" className="text-xs font-bold text-navy-700 hover:underline">All sermons →</Link>
        </div>
        <ul className="divide-y divide-slate-100">
          {data.recentSermons.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <p className="text-sm font-bold text-navy-900">{s.title}</p>
                <p className="text-xs text-slate-500">{s.series} · {s.scripture} · {s.preacher}</p>
              </div>
              <span className="shrink-0 text-xs text-slate-400">{shortDate(s.preached_at)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
