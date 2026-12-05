import { db, type Device } from "./db.ts";
import { buildReminders, type ReminderChoice } from "./reminders.ts";
import { isValidDateStr, isValidTimeStr } from "./time.ts";

export type TaskInput = {
  title?: unknown;
  due_date?: unknown;
  due_time?: unknown;
  notes?: unknown;
  recurrence?: unknown;
  reminders?: ReminderChoice;
};

export function cleanTaskInput(t: TaskInput) {
  const title = typeof t.title === "string" ? t.title.trim().slice(0, 200) : "";
  if (!title) return null;
  return {
    title,
    due_date: isValidDateStr(t.due_date) ? t.due_date : null,
    due_time: isValidTimeStr(t.due_time) ? t.due_time : null,
    notes: typeof t.notes === "string" && t.notes.trim() ? t.notes.trim().slice(0, 300) : null,
    recurrence: typeof t.recurrence === "string" && t.recurrence.trim() ? t.recurrence.trim().slice(0, 80) : null,
  };
}

/** Replaces a task's unsent reminders with freshly built defaults. */
export async function rebuildReminders(device: Device, taskId: string, due_date: string | null, due_time: string | null, choice?: ReminderChoice) {
  const supabase = db();
  await supabase.from("reminders").delete().eq("task_id", taskId).eq("sent", false);
  const times = buildReminders({ due_date, due_time, tz: device.tz, settings: device.settings, choice });
  if (times.length) {
    const { error } = await supabase
      .from("reminders")
      .insert(times.map((at) => ({ task_id: taskId, device_id: device.id, at: at.toISOString() })));
    if (error) throw error;
  }
  return times;
}

export async function createTask(device: Device, input: TaskInput, messageId: string | null) {
  const clean = cleanTaskInput(input);
  if (!clean) return null;
  const supabase = db();
  const { data, error } = await supabase
    .from("tasks")
    .insert({ device_id: device.id, message_id: messageId, ...clean })
    .select("*")
    .single();
  if (error) throw error;
  await rebuildReminders(device, data.id, clean.due_date, clean.due_time, input.reminders);
  return data;
}
