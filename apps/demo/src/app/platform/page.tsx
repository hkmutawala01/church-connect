"use client";

import { useEffect, useState } from "react";
import { kes, shortDate } from "@/lib/format";

interface TenantRow {
  id: number;
  slug: string;
  name: string;
  city: string;
  country: string;
  plan_code: string;
  is_active: number;
  created_at: string;
  member_count: number;
  staff_count: number;
  lifetime_giving: number;
  gifts_last_30d: number;
}
interface Plan {
  code: string;
  name: string;
  price_kes: number;
  max_members: number;
  features: string;
}
interface LogRow {
  action: string;
  entity: string;
  detail: string;
  created_at: string;
  tenant: string | null;
}

export default function PlatformPage() {
  const [tenants, setTenants] = useState<TenantRow[] | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [stats, setStats] = useState<{ activeTenants: number; totalTenants: number; totalMembers: number; totalGiving: number } | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await fetch("/api/platform/overview");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else {
        setTenants(d.tenants);
        setPlans(d.plans);
        setStats(d.stats);
        setLog(d.recentLog);
      }
    } catch {
      setError("Could not load platform data. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function act(payload: Record<string, unknown>, msg: string) {
    setBusy(true);
    setOk(null);
    setError(null);
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) setError(d?.error || "Action failed.");
      else {
        setOk(msg);
        await load();
      }
    } catch {
      setError("Action failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Platform console</h1>
        <p className="text-sm text-slate-600">All church workspaces on the Church Connect platform — plans, usage and lifecycle.</p>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">{error}</div>}
      {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-700">{ok}</div>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Church workspaces</p>
          <p className="mt-1.5 text-2xl font-extrabold text-navy-900">
            {stats ? `${stats.activeTenants} / ${stats.totalTenants}` : "…"}
          </p>
          <p className="mt-1 text-xs text-slate-500">active / provisioned</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Members across platform</p>
          <p className="mt-1.5 text-2xl font-extrabold text-navy-900">{stats ? stats.totalMembers : "…"}</p>
          <p className="mt-1 text-xs text-slate-500">all tenants combined</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Lifetime giving processed</p>
          <p className="mt-1.5 text-2xl font-extrabold text-navy-900">{stats ? kes(stats.totalGiving) : "…"}</p>
          <p className="mt-1 text-xs text-slate-500">completed gifts, all tenants</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">MRR (plan value)</p>
          <p className="mt-1.5 text-2xl font-extrabold text-navy-900">
            {tenants && plans.length ? kes(tenants.reduce((sum, t) => sum + (plans.find((p) => p.code === t.plan_code)?.price_kes || 0), 0)) : "…"}
          </p>
          <p className="mt-1 text-xs text-slate-500">monthly recurring at list price</p>
        </div>
      </div>

      {/* Tenants */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <p className="border-b border-slate-200 px-5 py-3.5 font-bold text-navy-900">Church workspaces</p>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Church</th>
              <th className="px-5 py-2.5">Plan</th>
              <th className="px-5 py-2.5 text-right">Members</th>
              <th className="px-5 py-2.5 text-right">Staff</th>
              <th className="px-5 py-2.5 text-right">Lifetime giving</th>
              <th className="px-5 py-2.5">Status</th>
              <th className="px-5 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(tenants ?? []).map((t) => {
              const plan = plans.find((p) => p.code === t.plan_code);
              return (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-navy-900">{t.name}</p>
                    <p className="text-xs text-slate-500">{t.city}, {t.country} · since {shortDate(t.created_at)}</p>
                  </td>
                  <td className="px-5 py-3">
                    <select
                      value={t.plan_code}
                      disabled={busy}
                      onChange={(e) => act({ action: "change_plan", tenantId: t.id, planCode: e.target.value }, `${t.name} moved to ${e.target.value} plan.`)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-navy-600"
                    >
                      {plans.map((p) => (
                        <option key={p.code} value={p.code}>{p.name} ({kes(p.price_kes)}/mo)</option>
                      ))}
                    </select>
                    {plan && (
                      <p className="mt-1 text-[11px] text-slate-400">
                        cap {plan.max_members.toLocaleString()} members
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right font-bold text-navy-900">{t.member_count}</td>
                  <td className="px-5 py-3 text-right text-slate-600">{t.staff_count}</td>
                  <td className="px-5 py-3 text-right text-slate-600">{kes(t.lifetime_giving)}</td>
                  <td className="px-5 py-3">
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${t.is_active ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                      {t.is_active ? "Active" : "Suspended"}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => act({ action: "set_active", tenantId: t.id, isActive: t.is_active ? 0 : 1 }, t.is_active ? `${t.name} suspended.` : `${t.name} reactivated.`)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60 ${t.is_active ? "bg-red-600 hover:bg-red-500" : "bg-emerald-600 hover:bg-emerald-500"}`}
                    >
                      {t.is_active ? "Suspend" : "Activate"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Plans */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="font-bold text-navy-900">Subscription plans</p>
          <div className="mt-3 space-y-3">
            {plans.map((p) => (
              <div key={p.code} className="rounded-lg bg-slate-50 p-4">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-navy-900">{p.name}</p>
                  <p className="text-sm font-extrabold text-gold-500">{p.price_kes === 0 ? "Free" : `${kes(p.price_kes)}/mo`}</p>
                </div>
                <p className="mt-1 text-xs text-slate-600">{p.features}</p>
                <p className="text-[11px] text-slate-400">Up to {p.max_members.toLocaleString()} members</p>
              </div>
            ))}
          </div>
        </div>

        {/* Isolation proof + audit */}
        <div className="space-y-6">
          <div className="rounded-xl border border-navy-100 bg-navy-50 p-5">
            <p className="font-bold text-navy-900">Tenant isolation — how it works</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Every API query is scoped by the signed-in user&apos;s church workspace. When you sign in as
              <span className="font-semibold text-navy-900"> owner@hkm.example</span>, you only ever see HKM Ministries
              data; signing in as <span className="font-semibold text-navy-900">owner@grace.example</span> shows only
              Grace Community Church. The platform console above is the only cross-tenant view, and it is restricted to
              the platform administrator role.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white">
            <p className="border-b border-slate-200 px-5 py-3.5 font-bold text-navy-900">Platform activity log</p>
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {log.map((l, i) => (
                <li key={i} className="px-5 py-2.5 text-xs">
                  <span className="font-bold text-navy-900">{l.action.replace(/_/g, " ")}</span>
                  <span className="text-slate-500"> · {l.tenant || "platform"}</span>
                  <span className="block text-slate-400">{l.detail}</span>
                  <span className="block text-[10px] text-slate-300">{l.created_at}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
