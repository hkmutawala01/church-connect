"use client";

import { useEffect, useState } from "react";
import { shortDate } from "@/lib/format";

interface Session {
  id: number;
  session_date: string;
  service: string;
  recorded_by: string;
  total: number;
}
interface Service {
  id: number;
  title: string;
  day_of_week: string;
  start_time: string;
}

export default function AttendancePage() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [serviceId, setServiceId] = useState<number | "">("");
  const [sessionDate, setSessionDate] = useState(new Date().toISOString().slice(0, 10));
  const [adults, setAdults] = useState("");
  const [youth, setYouth] = useState("");
  const [children, setChildren] = useState("");

  async function load() {
    try {
      const res = await fetch("/api/admin/attendance");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else {
        setSessions(d.sessions);
        setServices(d.services);
        if (d.services[0]) setServiceId(d.services[0].id);
      }
    } catch {
      setError("Could not load attendance. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function record(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceId, sessionDate, adults: Number(adults) || 0, youth: Number(youth) || 0, children: Number(children) || 0 }),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) {
        setFormError(d?.error || "Could not record attendance.");
      } else {
        setOk(`Attendance recorded — ${d.total} total.`);
        setAdults(""); setYouth(""); setChildren("");
        await load();
      }
    } catch {
      setFormError("Could not record attendance. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Attendance</h1>
        <p className="text-sm text-slate-600">Headcounts per service — recorded for your church workspace only.</p>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}

      <form onSubmit={record} className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="font-bold text-navy-900">Record a service headcount</p>
        {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
        {ok && <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-700">{ok}</div>}
        <div className="mt-3 grid gap-3 sm:grid-cols-5">
          <select
            value={serviceId}
            onChange={(e) => setServiceId(Number(e.target.value) || "")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600 sm:col-span-2"
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.day_of_week} {s.start_time})
              </option>
            ))}
          </select>
          <input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
          <input type="number" min={0} value={adults} onChange={(e) => setAdults(e.target.value)} placeholder="Adults" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
          <div className="grid grid-cols-2 gap-2 sm:col-span-2">
            <input type="number" min={0} value={youth} onChange={(e) => setYouth(e.target.value)} placeholder="Youth" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input type="number" min={0} value={children} onChange={(e) => setChildren(e.target.value)} placeholder="Children" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
          </div>
          <button type="submit" disabled={busy} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60 sm:col-span-3">
            {busy ? "Saving…" : "Record attendance"}
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Date</th>
              <th className="px-5 py-2.5">Service</th>
              <th className="px-5 py-2.5">Recorded by</th>
              <th className="px-5 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(sessions ?? []).map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-5 py-2.5 font-semibold text-navy-900">{shortDate(s.session_date)}</td>
                <td className="px-5 py-2.5 text-slate-600">{s.service}</td>
                <td className="px-5 py-2.5 text-slate-500">{s.recorded_by || "—"}</td>
                <td className="px-5 py-2.5 text-right font-extrabold text-navy-900">{s.total}</td>
              </tr>
            ))}
            {sessions && sessions.length === 0 && (
              <tr><td colSpan={4} className="px-5 py-10 text-center text-sm text-slate-400">No attendance recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
