"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const DEMO_ACCOUNTS = [
  { name: "Platform Administrator", email: "platform@churchconnect.dev", role: "Platform console — manages all churches", portal: "Platform" },
  { name: "David Mwangi", email: "owner@hkm.example", role: "Church owner — HKM Ministries", portal: "Admin" },
  { name: "Mary Achieng", email: "pastor@hkm.example", role: "Senior Pastor — pastoral care", portal: "Pastor" },
  { name: "Grace Wanjiru", email: "admin@hkm.example", role: "Church administrator", portal: "Admin" },
  { name: "Peter Kamau", email: "finance@hkm.example", role: "Finance team", portal: "Admin" },
];
const DEMO_PASSWORD = "Church@2026";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      let data: { ok?: boolean; redirectTo?: string; error?: string } | null = null;
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      }

      if (!res.ok || !data?.ok) {
        setError(data?.error || `Sign-in failed (HTTP ${res.status}). Please try again.`);
        setLoading(false);
        return;
      }

      setNotice("Signed in — opening your workspace…");
      router.push(data.redirectTo || "/");
      router.refresh();
    } catch {
      setError("Cannot reach the sign-in service. Check your connection and try again.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 lg:grid lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-navy-900 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, #2a568c 0, transparent 45%), radial-gradient(circle at 80% 80%, #c9a227 0, transparent 40%)",
          }}
        />
        <Link href="/" className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold-500 text-lg font-black text-navy-950">CC</span>
          <div>
            <p className="text-lg font-bold text-white">Church Connect</p>
            <p className="text-xs text-navy-100">Church Management &amp; Digital Ministry</p>
          </div>
        </Link>

        <div className="relative">
          <h1 className="max-w-md text-4xl font-extrabold leading-tight text-white">
            One platform for your <span className="text-gold-400">church&apos;s whole life.</span>
          </h1>
          <p className="mt-4 max-w-md text-navy-100">
            Members and families, attendance, giving with M-Pesa, pastoral care, prayer and the Sunday experience —
            connected across web and mobile.
          </p>
          <div className="mt-8 flex gap-8">
            <div>
              <p className="text-3xl font-extrabold text-white">2</p>
              <p className="text-xs uppercase tracking-wide text-navy-100">Church workspaces</p>
            </div>
            <div>
              <p className="text-3xl font-extrabold text-white">KES</p>
              <p className="text-xs uppercase tracking-wide text-navy-100">Currency &amp; M-Pesa</p>
            </div>
            <div>
              <p className="text-3xl font-extrabold text-white">100%</p>
              <p className="text-xs uppercase tracking-wide text-navy-100">Open-source stack</p>
            </div>
          </div>
        </div>

        <p className="relative text-xs text-navy-100">
          First tenant: HKM Ministries · Nairobi, Kenya · Data isolated per church workspace
        </p>
      </div>

      {/* Form panel */}
      <div className="flex min-h-screen flex-col justify-center px-6 py-12 sm:px-12 lg:min-h-0">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-sm font-black text-gold-400">CC</span>
            <p className="text-lg font-bold text-navy-900">Church Connect</p>
          </div>

          <h2 className="text-2xl font-extrabold text-navy-900">Sign in to your workspace</h2>
          <p className="mt-1 text-sm text-slate-600">Use a demo account below or your church credentials.</p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
                {notice}
              </div>
            )}

            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-semibold text-slate-700">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@church.org"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 outline-none transition focus:border-navy-600 focus:ring-2 focus:ring-navy-100"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1 block text-sm font-semibold text-slate-700">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 outline-none transition focus:border-navy-600 focus:ring-2 focus:ring-navy-100"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-navy-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <div className="mt-8">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Demo accounts</p>
              <span className="rounded-full bg-gold-100 px-2.5 py-0.5 text-[11px] font-bold text-yellow-800">
                Password: {DEMO_PASSWORD}
              </span>
            </div>
            <ul className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {DEMO_ACCOUNTS.map((a) => (
                <li key={a.email}>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(a.email);
                      setPassword(DEMO_PASSWORD);
                      setError(null);
                      setNotice(null);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-navy-50"
                  >
                    <span>
                      <span className="block text-sm font-semibold text-navy-900">{a.name}</span>
                      <span className="block text-xs text-slate-500">{a.email} · {a.role}</span>
                    </span>
                    <span className="shrink-0 rounded-md bg-navy-100 px-2 py-1 text-[11px] font-bold text-navy-800">{a.portal}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-500">
              Also try <span className="font-semibold">owner@grace.example</span> to see tenant isolation in action.
            </p>
          </div>

          <p className="mt-8 text-center text-xs text-slate-500">
            <Link href="/" className="font-semibold text-navy-700 hover:underline">
              ← Back to the HKM Ministries public site
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
