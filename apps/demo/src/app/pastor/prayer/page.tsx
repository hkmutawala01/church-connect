"use client";

import { useEffect, useState } from "react";
import { shortDate, titleCase } from "@/lib/format";

interface PrayerRequest {
  id: number;
  title: string;
  body: string;
  status: string;
  is_private: number;
  created_at: string;
  member: string | null;
}

const STATUS_STYLES: Record<string, string> = {
  new: "bg-amber-50 text-amber-700",
  praying: "bg-blue-50 text-blue-700",
  answered: "bg-emerald-50 text-emerald-700",
};

export default function PrayerPage() {
  const [requests, setRequests] = useState<PrayerRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [filter, setFilter] = useState("active");

  async function load() {
    try {
      const res = await fetch("/api/pastor/prayer");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else setRequests(d.requests);
    } catch {
      setError("Could not load prayer requests. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function act(payload: Record<string, unknown>, successMsg: string, reset = false) {
    setFormError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await fetch("/api/pastor/prayer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) {
        setFormError(d?.error || "Action failed.");
      } else {
        setOk(successMsg);
        if (reset) {
          setTitle(""); setBody("");
        }
        await load();
      }
    } catch {
      setFormError("Action failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const visible = (requests ?? []).filter((r) =>
    filter === "all" ? true : filter === "active" ? r.status !== "answered" : r.status === "answered"
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">Prayer requests</h1>
          <p className="text-sm text-slate-600">Carry one another&apos;s burdens — the prayer life of the church.</p>
        </div>
        <div className="flex gap-2">
          {[
            ["active", "Active"],
            ["answered", "Answered"],
            ["all", "All"],
          ].map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setFilter(v)}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                filter === v ? "bg-navy-900 text-white" : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}
      {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-700">{ok}</div>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          act({ action: "create", title, body }, "Prayer request added.", true);
        }}
        className="rounded-xl border border-slate-200 bg-white p-5"
      >
        <p className="font-bold text-navy-900">Add a prayer need</p>
        {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Prayer topic *" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
          <input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Details (optional)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600 sm:col-span-2" />
          <button type="submit" disabled={busy} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60 sm:col-span-3">
            {busy ? "Saving…" : "Add to prayer wall"}
          </button>
        </div>
      </form>

      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((r) => (
          <div key={r.id} className={`rounded-xl border bg-white p-5 ${r.status === "answered" ? "border-emerald-200" : "border-slate-200"}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold text-navy-900">{r.title}</p>
                <p className="text-xs text-slate-400">
                  {r.member || "Anonymous"} · {shortDate(r.created_at)}
                  {r.is_private ? " · private" : ""}
                </p>
              </div>
              <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLES[r.status] || "bg-slate-100"}`}>
                {titleCase(r.status)}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-600">{r.body}</p>
            <div className="mt-3 flex gap-2">
              {r.status === "new" && (
                <button type="button" disabled={busy} onClick={() => act({ action: "update_status", id: r.id, status: "praying" }, "Marked as praying.")} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-60">
                  Praying
                </button>
              )}
              {r.status !== "answered" && (
                <button type="button" disabled={busy} onClick={() => act({ action: "update_status", id: r.id, status: "answered" }, "Praise God — marked answered!")} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60">
                  Answered
                </button>
              )}
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
            No prayer requests in this view.
          </div>
        )}
      </div>
    </div>
  );
}
