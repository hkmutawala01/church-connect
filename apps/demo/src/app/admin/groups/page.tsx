"use client";

import { useEffect, useState } from "react";

interface Group {
  id: number;
  name: string;
  category: string;
  meets_on: string;
  leader: string | null;
  members: number;
}

export default function GroupsPage() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/groups")
      .then(async (res) => {
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("application/json")) throw new Error();
        return res.json();
      })
      .then((d) => {
        if (d.error) setError(d.error);
        else setGroups(d.groups);
      })
      .catch(() => setError("Could not load groups. Please refresh."));
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Groups &amp; Ministries</h1>
        <p className="text-sm text-slate-600">Ministries, departments and small groups in your church workspace.</p>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(groups ?? []).map((g) => (
          <div key={g.id} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${g.category === "ministry" ? "bg-gold-100 text-yellow-800" : "bg-navy-100 text-navy-800"}`}>
                {g.category}
              </span>
              <span className="text-xs font-semibold text-slate-400">{g.members} members</span>
            </div>
            <p className="mt-2.5 font-bold text-navy-900">{g.name}</p>
            <p className="mt-1 text-xs text-slate-500">Lead: {g.leader || "—"}</p>
            <p className="text-xs text-slate-500">Meets: {g.meets_on}</p>
          </div>
        ))}
        {groups && groups.length === 0 && (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
            No groups yet.
          </div>
        )}
      </div>
    </div>
  );
}
