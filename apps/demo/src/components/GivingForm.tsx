"use client";

import { useState } from "react";

export default function GivingForm({ funds }: { funds: string[] }) {
  const [donorName, setDonorName] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [fund, setFund] = useState(funds[0] || "General Fund");
  const [channel, setChannel] = useState("mpesa");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ message: string; reference: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setReceipt(null);
    setBusy(true);
    try {
      const res = await fetch("/api/public/giving", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ donorName, phone, amount: Number(amount), fund, channel }),
      });
      let data: { ok?: boolean; message?: string; reference?: string; error?: string } | null = null;
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        try { data = await res.json(); } catch { data = null; }
      }
      if (!res.ok || !data?.ok) {
        setError(data?.error || `Payment could not be processed (HTTP ${res.status}).`);
      } else {
        setReceipt({ message: data.message || "Thank you for your gift!", reference: data.reference || "" });
        setDonorName(""); setPhone(""); setAmount("");
      }
    } catch {
      setError("Cannot reach the payment service. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-white/10 bg-white/5 p-6 sm:p-8">
      <p className="text-lg font-bold">Give online</p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-300/50 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-200">
          {error}
        </div>
      )}
      {receipt && (
        <div className="mt-4 rounded-lg border border-emerald-300/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">
          <p className="font-bold">{receipt.message}</p>
          <p className="mt-1 text-xs">Reference: {receipt.reference}</p>
        </div>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-navy-100">Full name</span>
          <input
            value={donorName}
            onChange={(e) => setDonorName(e.target.value)}
            placeholder="Jane Wanjiku"
            className="w-full rounded-lg border border-white/15 bg-navy-950/60 px-3.5 py-2.5 text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-navy-100">Phone (M-Pesa)</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0712 345 678"
            className="w-full rounded-lg border border-white/15 bg-navy-950/60 px-3.5 py-2.5 text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-navy-100">Amount (KES)</span>
          <input
            type="number"
            min={10}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="1000"
            className="w-full rounded-lg border border-white/15 bg-navy-950/60 px-3.5 py-2.5 text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-navy-100">Fund</span>
          <select
            value={fund}
            onChange={(e) => setFund(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-navy-950/60 px-3.5 py-2.5 text-white outline-none focus:border-gold-400"
          >
            {funds.map((f) => (
              <option key={f} value={f} className="text-slate-900">
                {f}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 flex gap-3">
        {[
          ["mpesa", "M-Pesa"],
          ["card", "Card"],
        ].map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setChannel(v)}
            className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-bold transition ${
              channel === v ? "bg-gold-500 text-navy-950" : "border border-white/15 text-white hover:bg-white/10"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <button
        type="submit"
        disabled={busy}
        className="mt-5 w-full rounded-lg bg-gold-500 px-4 py-3 text-sm font-bold text-navy-950 transition hover:bg-gold-400 disabled:opacity-60"
      >
        {busy ? "Processing…" : channel === "mpesa" ? "Give via M-Pesa" : "Give via Card"}
      </button>
      <p className="mt-3 text-center text-[11px] text-navy-100">
        Demo environment — no real money moves. A confirmation reference is generated instantly.
      </p>
    </form>
  );
}
