import type { ScheduleStatus, SessionPlanInsert } from "@/types/session.types";
import { toDateAndTime } from "./pickedDateTime";

/** What the "Schedule a session" form holds while the DM fills it in. */
export interface PlanDraft {
  /** The picked day and time; null until chosen. */
  when: Date | null;
  hours: number;
  title: string;
  /** Blank is no number: the session takes one when it starts. */
  number: number | null;
  minAttendance: number;
  note: string;
  status: Extract<ScheduleStatus, "proposed" | "confirmed">;
}

export function emptyPlanDraft(): PlanDraft {
  return { when: null, hours: 4, title: "", number: null, minAttendance: 1, note: "", status: "proposed" };
}

/** The row to insert for a complete draft; null while no day is picked. Blank text is null, never an empty string. */
export function planInsertFrom(draft: PlanDraft): SessionPlanInsert | null {
  if (draft.when === null) return null;
  const { date, time } = toDateAndTime(draft.when);
  return {
    scheduled_on: date,
    scheduled_time: time,
    schedule_status: draft.status,
    title: draft.title.trim() || null,
    number: typeof draft.number === "number" && Number.isFinite(draft.number) ? draft.number : null,
    duration_minutes: draft.hours > 0 ? Math.round(draft.hours * 60) : null,
    min_attendance: Math.max(1, Math.round(draft.minAttendance) || 1),
    schedule_note: draft.note.trim() || null,
  };
}
