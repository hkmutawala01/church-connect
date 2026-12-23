"use client";

import { useEffect, useState } from "react";
import { kes, shortDate } from "@/lib/format";

interface Overview {
  tenant: string;
  memberCount: number;
  newMembers30: number;
  lastSunday?: { session_date: string; total: number };
  givingMonth: number;
  givingAll: number;
  openCare: number;
  openPrayer: number;
  contactMessages: number;
  attendanceTrend: Array<{ date: string; total: number }>;
  givingByFund: Array<{ fund: string; total: number; gifts: number }>;
  recentDonations: Array<{ amount: number; channel: string; reference: string; donated_at: string; fund: string; donor: string | null }>;
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/overview")
      .then(async (res) => {
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("application/json")) throw new Error("bad content-type");
        return res.json();
      })
      .then((d) => {
        if (d && !d.error) setData(d);
        else setError(d?.error || "Could not load overview.");
      })
      .catch(() => setError("Could not load overview. Please refresh."));
  }, []);

  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>;
  if (!data) return <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Loading overview…</div>;

  const maxAttendance = Math.max(...data.attendanceTrend.map((t) => t.total), 1);

  const cards = [
    { label: "Members", value: String(data.memberCount), sub: `+${data.newMembers30} in last 30 days` },
    { label: "Last Sunday attendance", value: data.lastSunday ? String(data.lastSunday.total) : "—", sub: data.lastSunday ? shortDate(data.lastSunday.session_date) : "No service recorded" },
    { label: "Giving (30 days)", value: kes(data.givingMonth), sub: `Lifetime ${kes(data.givingAll)}` },
    { label: "Pastoral load", value: `${data.openCare} care · ${data.openPrayer} prayer`, sub: "Open items across portals" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Overview</h1>
        <p className="text-sm text-slate-600">{data.tenant} — snapshot of church health this month.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
            <p className="mt-1.5 text-2xl font-extrabold text-navy-900">{c.value}</p>
            <p className="mt-1 text-xs text-slate-500">{c.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Attendance trend */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="font-bold text-navy-900">Attendance — last 8 services</p>
          <div className="mt-4 flex h-40 items-end gap-2">
            {data.attendanceTrend.map((t) => (
              <div key={t.date} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-600">{t.total}</span>
                <div
                  className="w-full rounded-t-md bg-navy-700 transition-all hover:bg-navy-600"
                  style={{ height: `${Math.max(8, (t.total / maxAttendance) * 120)}px` }}
                  title={`${shortDate(t.date)} — ${t.total}`}
                />
                <span className="text-[10px] text-slate-400">{t.date.slice(5)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Giving by fund */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="font-bold text-navy-900">Giving by fund</p>
          <div className="mt-3 space-y-3">
            {data.givingByFund.map((f) => {
              const max = Math.max(...data.givingByFund.map((x) => x.total), 1);
              return (
                <div key={f.fund}>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                    <span>{f.fund}</span>
                    <span>
                      {kes(f.total)} · {f.gifts} gifts
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-gold-500" style={{ width: `${Math.max(3, (f.total / max) * 100)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent donations */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <p className="border-b border-slate-200 px-5 py-3.5 font-bold text-navy-900">Recent giving</p>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Date</th>
              <th className="px-5 py-2.5">Donor</th>
              <th className="px-5 py-2.5">Fund</th>
              <th className="px-5 py-2.5">Channel</th>
              <th className="px-5 py-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.recentDonations.map((d, i) => (
              <tr key={i} className="hover:bg-slate-50">
                <td className="px-5 py-2.5 text-slate-500">{shortDate(d.donated_at)}</td>
                <td className="px-5 py-2.5 font-semibold text-navy-900">{d.donor || "Well-wisher"}</td>
                <td className="px-5 py-2.5 text-slate-600">{d.fund}</td>
                <td className="px-5 py-2.5">
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                    d.channel === "mpesa" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                  }`}>
                    {d.channel}
                  </span>
                </td>
                <td className="px-5 py-2.5 text-right font-bold text-navy-900">{kes(d.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
