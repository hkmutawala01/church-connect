"use client";

import { useEffect, useState } from "react";
import { kes, shortDate } from "@/lib/format";

interface Donation {
  id: number;
  amount: number;
  channel: string;
  reference: string;
  status: string;
  donated_at: string;
  fund: string;
  donor: string | null;
}
interface Fund {
  id: number;
  name: string;
  restricted: number;
  total: number;
  gifts: number;
}
interface Pledge {
  amount: number;
  fulfilled_amount: number;
  due_date: string;
  member: string;
  fund: string;
}
interface MemberRef {
  id: number;
  full_name: string;
}

export default function GivingPage() {
  const [donations, setDonations] = useState<Donation[] | null>(null);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [members, setMembers] = useState<MemberRef[]>([]);
  const [monthTotal, setMonthTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [memberId, setMemberId] = useState<number | "">("");
  const [fundId, setFundId] = useState<number | "">("");
  const [amount, setAmount] = useState("");
  const [channel, setChannel] = useState("mpesa");

  async function load() {
    try {
      const res = await fetch("/api/admin/donations");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else {
        setDonations(d.donations);
        setFunds(d.funds);
        setPledges(d.pledges);
        setMembers(d.members);
        setMonthTotal(d.monthTotal);
        if (d.funds[0]) setFundId(d.funds[0].id);
      }
    } catch {
      setError("Could not load giving data. Please refresh.");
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
      const res = await fetch("/api/admin/donations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: memberId || null, fundId, amount: Number(amount), channel }),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) {
        setFormError(d?.error || "Could not record the gift.");
      } else {
        setOk(`Gift recorded — reference ${d.reference}.`);
        setAmount("");
        await load();
      }
    } catch {
      setFormError("Could not record the gift. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Giving &amp; Finance</h1>
        <p className="text-sm text-slate-600">All amounts in KES. M-Pesa, bank and cash gifts for your church workspace only.</p>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Received (30 days)</p>
          <p className="mt-1.5 text-2xl font-extrabold text-navy-900">{kes(monthTotal)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:col-span-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Funds</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {funds.map((f) => (
              <div key={f.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <span className="font-semibold text-navy-900">{f.name}</span>
                <span className="text-xs font-bold text-slate-600">{kes(f.total)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <form onSubmit={record} className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="font-bold text-navy-900">Record a gift</p>
        {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
        {ok && <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-700">{ok}</div>}
        <div className="mt-3 grid gap-3 sm:grid-cols-5">
          <select value={memberId} onChange={(e) => setMemberId(Number(e.target.value) || "")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600 sm:col-span-2">
            <option value="">Well-wisher (no member)</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.full_name}</option>
            ))}
          </select>
          <select value={fundId} onChange={(e) => setFundId(Number(e.target.value) || "")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600">
            {funds.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
          <input type="number" min={10} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (KES)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
          <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600">
            <option value="mpesa">M-Pesa</option>
            <option value="bank">Bank</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
          </select>
          <button type="submit" disabled={busy} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60 sm:col-span-5">
            {busy ? "Saving…" : "Record gift"}
          </button>
        </div>
      </form>

      {pledges.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="font-bold text-navy-900">Pledges</p>
          <div className="mt-3 space-y-3">
            {pledges.map((p, i) => {
              const pct = Math.min(100, Math.round((p.fulfilled_amount / p.amount) * 100));
              return (
                <div key={i}>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                    <span>{p.member} — {p.fund} (due {shortDate(p.due_date)})</span>
                    <span>{kes(p.fulfilled_amount)} of {kes(p.amount)}</span>
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-gold-500"}`} style={{ width: `${Math.max(3, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <p className="border-b border-slate-200 px-5 py-3.5 font-bold text-navy-900">All gifts</p>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Date</th>
              <th className="px-5 py-2.5">Donor</th>
              <th className="px-5 py-2.5">Fund</th>
              <th className="px-5 py-2.5">Channel</th>
              <th className="px-5 py-2.5">Reference</th>
              <th className="px-5 py-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(donations ?? []).map((d) => (
              <tr key={d.id} className="hover:bg-slate-50">
                <td className="px-5 py-2.5 text-slate-500">{shortDate(d.donated_at)}</td>
                <td className="px-5 py-2.5 font-semibold text-navy-900">{d.donor || "Well-wisher"}</td>
                <td className="px-5 py-2.5 text-slate-600">{d.fund}</td>
                <td className="px-5 py-2.5">
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${d.channel === "mpesa" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                    {d.channel}
                  </span>
                </td>
                <td className="px-5 py-2.5 font-mono text-xs text-slate-400">{d.reference}</td>
                <td className="px-5 py-2.5 text-right font-bold text-navy-900">{kes(d.amount)}</td>
              </tr>
            ))}
            {donations && donations.length === 0 && (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-400">No gifts recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
