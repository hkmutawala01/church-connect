"use client";

import { useEffect, useState } from "react";
import { shortDate } from "@/lib/format";

interface Announcement {
  id: number;
  title: string;
  body: string;
  published_at: string;
}
interface Message {
  id: number;
  name: string;
  email: string;
  message: string;
  created_at: string;
}

export default function AnnouncementsPage() {
  const [announcements, setAnnouncements] = useState<Announcement[] | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  async function load() {
    try {
      const res = await fetch("/api/admin/announcements");
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) throw new Error();
      const d = await res.json();
      if (d.error) setError(d.error);
      else {
        setAnnouncements(d.announcements);
        setMessages(d.messages);
      }
    } catch {
      setError("Could not load announcements. Please refresh.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setOk(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body }),
      });
      const ct = res.headers.get("content-type") || "";
      const d = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok || !d?.ok) {
        setFormError(d?.error || "Could not publish announcement.");
      } else {
        setOk("Announcement published to the public site.");
        setTitle(""); setBody("");
        await load();
      }
    } catch {
      setFormError("Could not publish announcement. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-navy-900">Announcements</h1>
        <p className="text-sm text-slate-600">Publish notices to the public site and review contact messages.</p>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700">{error}</div>}

      <form onSubmit={publish} className="rounded-xl border border-slate-200 bg-white p-5">
        <p className="font-bold text-navy-900">New announcement</p>
        {formError && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{formError}</div>}
        {ok && <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-700">{ok}</div>}
        <div className="mt-3 space-y-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Announcement title" className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600" />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message to the congregation…" rows={3} className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600" />
          <button type="submit" disabled={busy} className="rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-60">
            {busy ? "Publishing…" : "Publish"}
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <p className="font-bold text-navy-900">Published</p>
          {(announcements ?? []).map((a) => (
            <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-bold text-navy-900">{a.title}</p>
                <span className="shrink-0 text-xs text-slate-400">{shortDate(a.published_at)}</span>
              </div>
              <p className="mt-1 text-sm text-slate-600">{a.body}</p>
            </div>
          ))}
          {announcements && announcements.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">Nothing published yet.</div>
          )}
        </div>

        <div className="space-y-3">
          <p className="font-bold text-navy-900">Contact messages</p>
          {messages.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold text-navy-900">{m.name}</p>
                <span className="shrink-0 text-xs text-slate-400">{shortDate(m.created_at)}</span>
              </div>
              <p className="text-xs text-slate-500">{m.email}</p>
              <p className="mt-1 text-sm text-slate-600">{m.message}</p>
            </div>
          ))}
          {messages.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">No messages yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}
