"use client";

import { useEffect, useMemo, useState } from "react";
import { shortDate } from "@/lib/format";

interface Member {
  id: number;
  member_code: string;
  full_name: string;
  phone: string;
  email: string;
  status: string;
  joined_at: string;
}

export default function MembersPage() {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("member");

  async function load() {
    try {
      const res = await fetch("/api/admin/members");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else setMembers(d.members);
    } catch {
      setError("Could not load members. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (!members) return [];
    return members.filter(
      (m) =>
        (statusFilter === "all" || m.status === statusFilter) &&
        (q === "" || m.full_name.toLowerCase().includes(q.toLowerCase()) || m.member_code.toLowerCase().includes(q.toLowerCase()))
    );
  }, [members, q, statusFilter]);

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, phone, email, status }),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) {
        setFormError(d?.error || "Could not add member.");
      } else {
        setShowForm(false);
        setFullName(""); setPhone(""); setEmail(""); setStatus("member");
        await load();
      }
    } catch {
      setFormError("Could not add member. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">Members</h1>
          <p className="text-sm text-slate-600">{members ? `${filtered.length} of ${members.length} shown — your church workspace only` : "Loading…"}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className="rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-navy-800"
        >
          {showForm ? "Close form" : "+ Add member"}
        </button>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}

      {showForm && (
        <form onSubmit={addMember} className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="font-bold text-navy-900">New member</p>
          {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full name *" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600 sm:col-span-2" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (07xx…)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600" />
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-navy-600">
              <option value="member">Member</option>
              <option value="regular">Regular attendee</option>
              <option value="visitor">Visitor</option>
            </select>
            <button type="submit" disabled={busy} className="rounded-lg bg-gold-500 px-4 py-2 text-sm font-bold text-navy-950 hover:bg-gold-400 disabled:opacity-60 sm:col-span-3">
              {busy ? "Saving…" : "Save member"}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or member code…"
          className="min-w-56 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-navy-600"
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold outline-none focus:border-navy-600">
          <option value="all">All statuses</option>
          <option value="member">Members</option>
          <option value="regular">Regular</option>
          <option value="visitor">Visitors</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Code</th>
              <th className="px-5 py-2.5">Name</th>
              <th className="px-5 py-2.5">Phone</th>
              <th className="px-5 py-2.5">Status</th>
              <th className="px-5 py-2.5">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50">
                <td className="px-5 py-2.5 font-mono text-xs text-slate-500">{m.member_code}</td>
                <td className="px-5 py-2.5 font-semibold text-navy-900">{m.full_name}</td>
                <td className="px-5 py-2.5 text-slate-600">{m.phone || "—"}</td>
                <td className="px-5 py-2.5">
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                    m.status === "member" ? "bg-emerald-50 text-emerald-700" : m.status === "visitor" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"
                  }`}>
                    {m.status}
                  </span>
                </td>
                <td className="px-5 py-2.5 text-slate-500">{shortDate(m.joined_at)}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-400">
                  {members ? "No members match your search." : "Loading members…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
