"use client";

import { useEffect, useState } from "react";
import { shortDate, titleCase } from "@/lib/format";

interface CareCase {
  id: number;
  category: string;
  summary: string;
  priority: string;
  status: string;
  due_date: string;
  created_at: string;
  member: string;
  assigned_to_name: string | null;
}
interface MemberRef {
  id: number;
  full_name: string;
}

const STATUS_STYLES: Record<string, string> = {
  open: "bg-amber-50 text-amber-700",
  in_progress: "bg-blue-50 text-blue-700",
  closed: "bg-emerald-50 text-emerald-700",
};

export default function CarePage() {
  const [cases, setCases] = useState<CareCase[] | null>(null);
  const [members, setMembers] = useState<MemberRef[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("active");

  const [memberId, setMemberId] = useState<number | "">("");
  const [category, setCategory] = useState("hospital_visit");
  const [summary, setSummary] = useState("");
  const [priority, setPriority] = useState("normal");
  const [dueDate, setDueDate] = useState("");

  async function load() {
    try {
      const res = await fetch("/api/pastor/care");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else {
        setCases(d.cases);
        setMembers(d.members);
      }
    } catch {
      setError("Could not load care cases. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function act(payload: Record<string, unknown>, successMsg: string) {
    setFormError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await fetch("/api/pastor/care", {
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
        await load();
      }
    } catch {
      setFormError("Action failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const visible = (cases ?? []).filter((c) =>
    filter === "all" ? true : filter === "active" ? c.status !== "closed" : c.status === "closed"
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">Pastoral care</h1>
          <p className="text-sm text-slate-600">Hospital visits, welfare, counselling and bereavement follow-up.</p>
        </div>
        <div className="flex gap-2">
          {[
            ["active", "Active"],
            ["closed", "Closed"],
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
          act({ action: "create", memberId, category, summary, priority, dueDate }, "Care case created.").then(() => {
            setSummary(""); setDueDate(""); setMemberId("");
          });
        }}
        className="rounded-xl border border-slate-200 bg-white p-5"
      >
        <p className="font-bold text-navy-900">Open a care case</p>
        {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
        <div className="mt-3 grid gap-3 sm:grid-cols-5">
          <select value={memberId} onChange={(e) => setMemberId(Number(e.target.value) || "")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600">
            <option value="">Select member *</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.full_name}</option>
            ))}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600">
            <option value="hospital_visit">Hospital visit</option>
            <option value="welfare">Welfare</option>
            <option value="counseling">Counselling</option>
            <option value="bereavement">Bereavement</option>
          </select>
          <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What is the need? *" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600 sm:col-span-3" />
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600">
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </select>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
          <button type="submit" disabled={busy} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60 sm:col-span-3">
            {busy ? "Saving…" : "Create case"}
          </button>
        </div>
      </form>

      <div className="grid gap-4 lg:grid-cols-2">
        {visible.map((c) => (
          <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold text-navy-900">{c.member}</p>
                <p className="text-xs uppercase tracking-wide text-slate-400">{titleCase(c.category)}</p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                {c.priority === "high" && <span className="rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">HIGH</span>}
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLES[c.status] || "bg-slate-100"}`}>
                  {titleCase(c.status)}
                </span>
              </div>
            </div>
            <p className="mt-2 text-sm text-slate-600">{c.summary}</p>
            <p className="mt-2 text-xs text-slate-400">
              Opened {shortDate(c.created_at)}
              {c.due_date ? ` · follow up by ${shortDate(c.due_date)}` : ""}
              {c.assigned_to_name ? ` · assigned to ${c.assigned_to_name}` : ""}
            </p>
            <div className="mt-3 flex gap-2">
              {c.status !== "in_progress" && c.status !== "closed" && (
                <button type="button" disabled={busy} onClick={() => act({ action: "update_status", id: c.id, status: "in_progress" }, "Case marked in progress.")} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-60">
                  Start
                </button>
              )}
              {c.status !== "closed" && (
                <button type="button" disabled={busy} onClick={() => act({ action: "update_status", id: c.id, status: "closed" }, "Case closed — well done.")} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60">
                  Close
                </button>
              )}
              {c.status === "closed" && (
                <button type="button" disabled={busy} onClick={() => act({ action: "update_status", id: c.id, status: "open" }, "Case reopened.")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60">
                  Reopen
                </button>
              )}
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
            No cases in this view.
          </div>
        )}
      </div>
    </div>
  );
}
