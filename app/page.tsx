"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, dueText, enablePush, isOverdue, registerServiceWorker, sendJson } from "@/lib/client";
import { formatDateLabel } from "@/lib/time";

type Task = {
  id: string;
  title: string;
  due_date: string | null;
  due_time: string | null;
  done: boolean;
  next_reminder: string | null;
};
type Note = { id: string; summary: string | null; original_text: string | null; transcript: string | null; source: string };
type Overview = {
  today: string;
  tz: string;
  free: { allowed: boolean; used: number; limit: number; days_left: number };
  push_enabled: boolean;
  tasks: Task[];
  notes: Note[];
  pending: { id: string; summary: string | null }[];
};

const TABS = ["Today", "Upcoming", "Notes", "Done"] as const;
type Tab = (typeof TABS)[number];

function Home() {
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => TABS.find((x) => x.toLowerCase() === params.get("tab")) ?? "Today");
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const urlError = params.get("error");

  const load = useCallback(async () => {
    const res = await api<Overview & { error?: string }>("/api/tasks");
    if (res.ok) {
      setData(res.data);
      setLoadError(null);
    } else {
      setLoadError(res.data?.error ?? "Could not load your tasks.");
    }
  }, []);

  useEffect(() => {
    registerServiceWorker();
    load();
    // Remember the phone's time zone so dates and reminders use local time.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api("/api/settings", sendJson("PATCH", { tz }));
  }, [load]);

  async function toggleDone(t: Task) {
    setData((d) => (d ? { ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, done: !t.done } : x)) } : d));
    await api(`/api/tasks/${t.id}`, sendJson("PATCH", { done: !t.done }));
    load();
  }

  async function submit(file?: File | null) {
    setAddError(null);
    if (!file && !text.trim()) {
      setAddError("Paste a message or choose a voice note first.");
      return;
    }
    setBusy(true);
    const form = new FormData();
    if (text.trim()) form.set("text", text.trim());
    if (file) form.set("audio", file);
    form.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone);
    const res = await api<{ draft_id?: string; limit?: boolean; error?: string }>("/api/process", { method: "POST", body: form });
    setBusy(false);
    if (res.ok && res.data.draft_id) {
      router.push(`/draft/${res.data.draft_id}`);
    } else if (res.data?.limit) {
      router.push("/limit");
    } else {
      setAddError(res.data?.error ?? "Something went wrong. Please try again.");
    }
  }

  async function turnOnReminders() {
    setPushMsg(null);
    setPushBusy(true);
    const r = await enablePush();
    setPushBusy(false);
    if (r.ok) {
      // Hide the prompt right away; the refresh below confirms it.
      setData((d) => (d ? { ...d, push_enabled: true } : d));
      load();
    } else setPushMsg(r.reason);
  }

  const groups = useMemo(() => {
    if (!data) return null;
    const open = data.tasks.filter((t) => !t.done);
    const today = open.filter((t) => t.due_date && t.due_date <= data.today);
    const upcoming = open.filter((t) => t.due_date && t.due_date > data.today);
    const noDate = open.filter((t) => !t.due_date);
    const done = data.tasks.filter((t) => t.done);
    return { today, upcoming, noDate, done };
  }, [data]);

  function row(t: Task) {
    return (
      <div key={t.id} className={`task ${t.done ? "done" : ""}`}>
        <button className={`check ${t.done ? "on" : ""}`} aria-label={t.done ? "Mark not done" : "Mark done"} onClick={() => toggleDone(t)}>
          {t.done ? "✓" : ""}
        </button>
        <Link href={`/task/${t.id}`} className="body">
          <div className="title">{t.title}</div>
          <div className="meta">
            {data && isOverdue(t.due_date, data.today) && !t.done ? (
              <span className="overdue">{dueText(t.due_date, t.due_time, data.today)}</span>
            ) : (
              <span>{data ? dueText(t.due_date, t.due_time, data.today) : ""}</span>
            )}
            {t.next_reminder && !t.done ? " · 🔔" : ""}
          </div>
        </Link>
      </div>
    );
  }

  const nothingYet = data && data.tasks.length === 0 && data.notes.length === 0;

  return (
    <>
      <div className="topbar">
        <div>
          <div className="eyebrow">
            <b>{"Don't Forget"}</b>
            {data ? ` · ${formatDateLabel(data.today)}` : ""}
          </div>
          <h1>Your tasks</h1>
        </div>
        <Link href="/settings" className="iconbtn" aria-label="Settings">⚙</Link>
      </div>

      {urlError && <div className="banner error">{urlError}</div>}
      {loadError && <div className="banner error">{loadError}</div>}

      {data && data.pending.length > 0 && (
        <Link href={`/draft/${data.pending[0].id}`} className="banner" style={{ display: "block" }}>
          <b>A message is waiting for you</b>
          {data.pending[0].summary || "Tap to review it."}
        </Link>
      )}

      {data && !data.push_enabled && !nothingYet && (
        <div className="card soft">
          <b>Get reminded on time</b>
          <p className="muted">Turn on notifications so reminders reach you even when the app is closed.</p>
          <button className="primary" onClick={turnOnReminders} disabled={pushBusy}>
            {pushBusy ? "Turning on…" : "Turn on reminders"}
          </button>
          {pushMsg && <p className="small" style={{ color: "var(--danger)" }}>{pushMsg}</p>}
        </div>
      )}

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {t}
            {t === "Today" && groups && groups.today.length > 0 ? ` ${groups.today.length}` : ""}
          </button>
        ))}
      </div>

      {!data && !loadError && <p className="muted">Loading…</p>}

      {data && groups && nothingYet && (
        <div className="empty">
          <h2>Nothing here yet</h2>
          <p>
            In WhatsApp, press and hold a message, tap Forward or Share, and choose <b>{"Don't Forget"}</b>.
          </p>
          <p>On iPhone, use the + button to paste a message instead.</p>
          {!data.push_enabled && (
            <p style={{ marginTop: 18 }}>
              <button className="primary" onClick={turnOnReminders} disabled={pushBusy}>
                {pushBusy ? "Turning on…" : "Turn on reminders"}
              </button>
            </p>
          )}
          {pushMsg && <p className="small" style={{ color: "var(--danger)" }}>{pushMsg}</p>}
        </div>
      )}

      {data && groups && !nothingYet && tab === "Today" && (
        <>
          {groups.today.length === 0 && <div className="empty"><p>Nothing due today.</p></div>}
          {groups.today.map(row)}
        </>
      )}

      {data && groups && !nothingYet && tab === "Upcoming" && (
        <>
          {groups.upcoming.length === 0 && groups.noDate.length === 0 && <div className="empty"><p>Nothing coming up.</p></div>}
          {groups.upcoming.map(row)}
          {groups.noDate.length > 0 && <div className="section-title">No date</div>}
          {groups.noDate.map(row)}
        </>
      )}

      {data && tab === "Notes" && (
        <>
          {data.notes.length === 0 && <div className="empty"><p>Messages you keep as notes show up here.</p></div>}
          {data.notes.map((n) => (
            <div key={n.id} className="card">
              <b>{n.summary || "Note"}</b>
              <p className="quote">{n.transcript || n.original_text}</p>
              <button
                className="text danger"
                onClick={async () => {
                  await api(`/api/messages/${n.id}`, { method: "DELETE" });
                  load();
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </>
      )}

      {data && groups && tab === "Done" && (
        <>
          {groups.done.length === 0 && <div className="empty"><p>Completed tasks show up here.</p></div>}
          {groups.done.map(row)}
        </>
      )}

      {data && (
        <p className="muted small" style={{ textAlign: "center", marginTop: 28 }}>
          {data.free.allowed
            ? `${Math.max(0, data.free.limit - data.free.used)} of ${data.free.limit} free messages left · ${data.free.days_left} days`
            : "Free messages used up"}
        </p>
      )}

      {adding && (
        <div className="card" style={{ position: "fixed", left: 12, right: 12, bottom: 88, maxWidth: 536, margin: "0 auto", boxShadow: "0 10px 40px rgba(0,0,0,.2)" }}>
          <div className="stack">
            <label className="field">
              <span>Paste a WhatsApp message</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Kal maid nahi aayegi, Sunday bhi chhutti" />
            </label>
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => submit(null)}>
                {busy ? <span className="spinner" /> : null} {busy ? "Reading…" : "Make a task"}
              </button>
              <button disabled={busy} onClick={() => fileRef.current?.click()}>Upload voice note</button>
              <input
                ref={fileRef}
                type="file"
                accept="audio/*,.opus,.ogg,.m4a,.mp3,.aac,.wav"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) submit(f);
                }}
              />
            </div>
            {addError && <p className="small" style={{ color: "var(--danger)" }}>{addError}</p>}
          </div>
        </div>
      )}

      <div className="bottombar">
        <div className="inner">
          <button className="primary block" onClick={() => setAdding((v) => !v)}>
            {adding ? "Close" : "+ Add a message"}
          </button>
        </div>
      </div>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p className="muted">Loading…</p>}>
      <Home />
    </Suspense>
  );
}
