"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, fmtInstant, sendJson } from "@/lib/client";
import { zonedToUtc } from "@/lib/time";

type Detail = {
  task: { id: string; title: string; due_date: string | null; due_time: string | null; notes: string | null; done: boolean };
  reminders: { id: string; at: string; sent: boolean }[];
  message: { source: string; original_text: string | null; transcript: string | null; summary: string | null } | null;
  tz: string;
};

export default function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [newReminder, setNewReminder] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await api<Detail & { error?: string }>(`/api/tasks/${id}`);
    if (!res.ok) {
      setError(res.data?.error ?? "Could not open this task.");
      return;
    }
    setD(res.data);
    setTitle(res.data.task.title);
    setDate(res.data.task.due_date ?? "");
    setTime(res.data.task.due_time ?? "");
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    const res = await api<{ error?: string }>(`/api/tasks/${id}`, sendJson("PATCH", { title, due_date: date || null, due_time: time || null }));
    setBusy(false);
    if (!res.ok) return setError(res.data?.error ?? "Could not save.");
    router.push("/");
  }

  async function toggleDone() {
    if (!d) return;
    await api(`/api/tasks/${id}`, sendJson("PATCH", { done: !d.task.done }));
    router.push("/");
  }

  async function remove() {
    if (!confirm("Delete this task?")) return;
    await api(`/api/tasks/${id}`, { method: "DELETE" });
    router.push("/");
  }

  async function addReminder() {
    if (!d || !newReminder) return;
    const [day, hm] = newReminder.split("T");
    const at = zonedToUtc(day, hm.slice(0, 5), d.tz).toISOString();
    const res = await api<{ error?: string }>(`/api/tasks/${id}/reminders`, sendJson("POST", { at }));
    if (!res.ok) return setError(res.data?.error ?? "Could not add that reminder.");
    setNewReminder("");
    setError(null);
    load();
  }

  async function removeReminder(rid: string) {
    await api(`/api/tasks/${id}/reminders`, sendJson("DELETE", { reminder_id: rid }));
    load();
  }

  if (error && !d) {
    return (
      <>
        <div className="banner error">{error}</div>
        <Link href="/" className="btn">Back to tasks</Link>
      </>
    );
  }
  if (!d) return <p className="muted">Loading…</p>;

  const upcoming = d.reminders.filter((r) => !r.sent);
  const source = d.message?.transcript || d.message?.original_text;

  return (
    <>
      <div className="topbar">
        <div className="row">
          <Link href="/" className="iconbtn" aria-label="Back">←</Link>
          <h1 style={{ fontSize: "1.3rem" }}>Task</h1>
        </div>
        <button className="text danger" onClick={remove}>Delete</button>
      </div>

      <div className="card stack">
        <label className="field">
          <span>Task</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid2">
          <label className="field">
            <span>Due date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Time (optional)</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        <p className="muted small">Changing the date or time resets your reminders to the defaults.</p>
      </div>

      <div className="card stack">
        <h2>Reminders</h2>
        {upcoming.length === 0 && <p className="muted">No reminders scheduled.</p>}
        <div className="chips">
          {upcoming.map((r) => (
            <span key={r.id} className="chip on">
              {fmtInstant(r.at, d.tz)}{" "}
              <button className="text" style={{ padding: "0 0 0 6px" }} aria-label="Remove reminder" onClick={() => removeReminder(r.id)}>✕</button>
            </span>
          ))}
        </div>
        <div className="row">
          <input type="datetime-local" value={newReminder} onChange={(e) => setNewReminder(e.target.value)} />
          <button onClick={addReminder} disabled={!newReminder}>Add</button>
        </div>
      </div>

      {source && (
        <div className="card">
          <div className="eyebrow">Original {d.message?.source === "audio" ? "voice note" : "message"}</div>
          <p className="quote">{source}</p>
        </div>
      )}

      {error && <div className="banner error">{error}</div>}

      <div className="bottombar">
        <div className="inner">
          <button onClick={toggleDone}>{d.task.done ? "Mark not done" : "Mark done"}</button>
          <button className="primary" style={{ flex: 2 }} disabled={busy || !title.trim()} onClick={save}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </>
  );
}
