"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, fmtTime, sendJson } from "@/lib/client";
import { addDays } from "@/lib/time";

type ServerTask = {
  title: string;
  due_date: string | null;
  due_time: string | null;
  check: { message: string; options: { date: string; label: string }[] } | null;
};
type Draft = {
  message: {
    id: string;
    source: "text" | "audio";
    original_text: string | null;
    transcript: string | null;
    summary: string | null;
    language: string | null;
    status: string;
    tasks: ServerTask[];
  };
  today: string;
  settings: { morning_time: string; evening_before: boolean; evening_time: string };
};

type EditTask = {
  title: string;
  due_date: string | null;
  due_time: string | null;
  check: ServerTask["check"];
  evening: boolean;
  morning: boolean;
  hour: boolean;
  noDate?: boolean;
};

export default function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<EditTask[]>([]);
  const [busy, setBusy] = useState(false);
  const [askReminder, setAskReminder] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await api<Draft & { error?: string }>(`/api/draft/${id}`);
      if (!res.ok) {
        setError(res.data?.error ?? "Could not open this message.");
        return;
      }
      const d = res.data;
      setDraft(d);
      setTasks(
        d.message.tasks.map((t) => ({
          title: t.title,
          due_date: t.due_date,
          due_time: t.due_time,
          check: t.check,
          evening: d.settings.evening_before,
          morning: true,
          hour: true,
        }))
      );
    })();
  }, [id]);

  const source = draft?.message.transcript || draft?.message.original_text || "";
  const isTask = tasks.length > 0;

  function update(i: number, patch: Partial<EditTask>) {
    setTasks((list) => list.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  }

  async function post(body: unknown) {
    setBusy(true);
    setError(null);
    const res = await api<{ error?: string }>(`/api/draft/${id}`, sendJson("POST", body));
    setBusy(false);
    if (!res.ok) {
      setError(res.data?.error ?? "Something went wrong. Please try again.");
      return false;
    }
    return true;
  }

  async function save() {
    const ok = await post({
      action: "save",
      tasks: tasks.map((t) => ({
        title: t.title,
        due_date: t.due_date,
        due_time: t.due_time,
        reminders: { evening_before: t.evening, morning: t.morning, hour_before: t.hour },
      })),
    });
    if (ok) router.push("/");
  }

  async function keepNote() {
    if (await post({ action: "note" })) router.push("/?tab=notes");
  }

  async function discard() {
    if (await post({ action: "discard" })) router.push("/");
  }

  function startReminder() {
    setTasks([
      {
        title: draft?.message.summary || source.slice(0, 80),
        due_date: null,
        due_time: null,
        check: null,
        evening: draft?.settings.evening_before ?? true,
        morning: true,
        hour: true,
      },
    ]);
    setAskReminder(true);
  }

  const today = draft?.today ?? "";
  const tomorrow = today ? addDays(today, 1) : "";
  const pendingChoice = useMemo(() => tasks.some((t) => t.check && t.due_date === null && !t.noDate), [tasks]);

  if (error && !draft) {
    return (
      <>
        <div className="banner error">{error}</div>
        <Link href="/" className="btn">Back to tasks</Link>
      </>
    );
  }
  if (!draft) return <p className="muted">Opening your message…</p>;

  return (
    <>
      <div className="topbar">
        <div className="row">
          <Link href="/" className="iconbtn" aria-label="Back">←</Link>
          <h1 style={{ fontSize: "1.3rem" }}>Review</h1>
        </div>
      </div>

      <div className="card">
        <div className="eyebrow">{draft.message.source === "audio" ? "Voice note" : "Message"}</div>
        <p style={{ fontWeight: 600, fontSize: "1.05rem", margin: "4px 0 6px" }}>{draft.message.summary || "Message"}</p>
        {source && (
          <details>
            <summary>{draft.message.source === "audio" ? "Show what was said" : "Show original message"}</summary>
            <p className="quote">{source}</p>
          </details>
        )}
      </div>

      {!isTask && !askReminder && (
        <div className="card soft stack">
          <div>
            <b>This looks like an update, not a task.</b>
            <p className="muted">Keep it as a note, add a reminder, or discard it.</p>
          </div>
          <div className="stack">
            <button className="primary block" disabled={busy} onClick={startReminder}>Add a reminder</button>
            <button className="block" disabled={busy} onClick={keepNote}>Keep as note</button>
            <button className="text danger block" disabled={busy} onClick={discard}>Discard</button>
          </div>
        </div>
      )}

      {(isTask || askReminder) &&
        tasks.map((t, i) => {
          const choice = t.check;
          const needsDate = !!choice && t.due_date === null && !t.noDate;
          return (
            <div key={i} className="card stack">
              <label className="field">
                <span>Task</span>
                <input type="text" value={t.title} onChange={(e) => update(i, { title: e.target.value })} />
              </label>

              {choice && needsDate && (
                <div className="banner">
                  <b>Check the date</b>
                  {choice.message}
                  <div className="chips" style={{ marginTop: 10 }}>
                    {choice.options.map((o) => (
                      <button key={o.date} className="chip" onClick={() => update(i, { due_date: o.date })}>{o.label}</button>
                    ))}
                    <button className="chip" onClick={() => update(i, { noDate: true })}>No date</button>
                  </div>
                </div>
              )}

              {!needsDate && (
                <>
                  <div className="grid2">
                    <label className="field">
                      <span>Due date</span>
                      <input type="date" value={t.due_date ?? ""} onChange={(e) => update(i, { due_date: e.target.value || null })} />
                    </label>
                    <label className="field">
                      <span>Time (optional)</span>
                      <input type="time" value={t.due_time ?? ""} onChange={(e) => update(i, { due_time: e.target.value || null })} />
                    </label>
                  </div>
                  <div className="chips">
                    <button className="chip" onClick={() => update(i, { due_date: today })}>Today</button>
                    <button className="chip" onClick={() => update(i, { due_date: tomorrow })}>Tomorrow</button>
                  </div>

                  {t.due_date ? (
                    <div>
                      <div className="eyebrow" style={{ marginBottom: 6 }}>Remind me</div>
                      <div className="chips">
                        <button className={`chip ${t.evening ? "on" : ""}`} onClick={() => update(i, { evening: !t.evening })}>
                          Evening before · {fmtTime(draft.settings.evening_time)}
                        </button>
                        <button className={`chip ${t.morning ? "on" : ""}`} onClick={() => update(i, { morning: !t.morning })}>
                          Morning of · {fmtTime(draft.settings.morning_time)}
                        </button>
                        {t.due_time && (
                          <button className={`chip ${t.hour ? "on" : ""}`} onClick={() => update(i, { hour: !t.hour })}>
                            1 hour before
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="muted small">Add a date to get reminders.</p>
                  )}
                </>
              )}

              {tasks.length > 1 && (
                <button className="text danger" onClick={() => setTasks((l) => l.filter((_, idx) => idx !== i))}>Remove this task</button>
              )}
            </div>
          );
        })}

      {error && <div className="banner error">{error}</div>}

      {(isTask || askReminder) && (
        <div className="bottombar">
          <div className="inner">
            <button className="text danger" disabled={busy} onClick={discard}>Discard</button>
            <button
              className="primary"
              style={{ flex: 2 }}
              disabled={busy || pendingChoice || tasks.every((t) => !t.title.trim())}
              onClick={save}
            >
              {busy ? "Saving…" : tasks.length > 1 ? `Save ${tasks.length} tasks` : "Save task"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
