"use client";

import { useState } from "react";

export default function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await fetch("/api/public/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message }),
      });
      let data: { ok?: boolean; message?: string; error?: string } | null = null;
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        try { data = await res.json(); } catch { data = null; }
      }
      if (!res.ok || !data?.ok) {
        setError(data?.error || `Could not send your message (HTTP ${res.status}).`);
      } else {
        setOk(data.message || "Message sent!");
        setName(""); setEmail(""); setMessage("");
      }
    } catch {
      setError("Cannot reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8">
      <p className="text-lg font-bold text-navy-900">Send us a message</p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</div>
      )}
      {ok && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{ok}</div>
      )}

      <div className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 outline-none focus:border-navy-600 focus:ring-2 focus:ring-navy-100"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 outline-none focus:border-navy-600 focus:ring-2 focus:ring-navy-100"
          />
        </div>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="How can we serve you?"
          rows={4}
          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 outline-none focus:border-navy-600 focus:ring-2 focus:ring-navy-100"
        />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-navy-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-navy-800 disabled:opacity-60"
        >
          {busy ? "Sending…" : "Send message"}
        </button>
      </div>
    </form>
  );
}
