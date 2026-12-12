import type { SessionCadence } from "@/types/scheduling.types";
import type { SessionPlanInsert, SessionPlanRow, SessionPlanUpdate } from "@/types/session.types";
import { eveningsBetween } from "@edge-shared/cadence.ts";

/**
 * Real-world "when do we play" logic, shared by the DM's Sessions timeline, the dashboard and the player Hearth
 * so none of them can disagree about which evening is next or how a countdown reads. `today` is always a LOCAL
 * "YYYY-MM-DD" (`useLocalToday`), never `toISOString().slice(0, 10)`, which is a UTC date.
 *
 * A session is ONE record from plan to played (#1437 t8). Its state is read off the row:
 * - planned  = `schedule_status` set, not started, no `played_on`; upcoming when `scheduled_on >= today`, missed
 *   when it is before.
 * - running  = started, not ended.
 * - held     = started or `played_on` set: an evening that happened.
 *
 * An evening on the schedule is either a REGULAR one, computed from the campaign's cadence (#1213) and never
 * stored, or a planned session. A regular evening gets a row only when something happens to it: renamed (status
 * 'regular'), moved (status proposed or confirmed, `replaces_date` = the original evening) or played. A cancelled
 * regular evening is a date in `cadence.skipped_dates`. A planned row with status 'regular' renamed its evening and
 * nothing else: the evening stays regular (its time, length, absences, Move and Cancel) and only its title comes
 * from the row.
 */

/** Everything the planned/held distinction reads. */
type SessionState = Pick<SessionPlanRow, "schedule_status" | "started_at" | "played_on">;

/** A session that is still only a plan: it has neither started nor been marked played. */
export function isPlanned(row: SessionState): boolean {
  return row.schedule_status !== null && row.started_at === null && row.played_on === null;
}

/** An evening that happened: the session was started, or logged as played. */
export function isHeld(row: Pick<SessionState, "started_at" | "played_on">): boolean {
  return row.started_at !== null || row.played_on !== null;
}

/** A planned session whose evening has gone by (it never started and was not marked played). */
export function isMissed(row: SessionState & Pick<SessionPlanRow, "scheduled_on">, today: string): boolean {
  return isPlanned(row) && row.scheduled_on !== null && row.scheduled_on < today;
}

/** Planned sessions (upcoming and missed), soonest first. */
export function plannedSessions<T extends SessionState & Pick<SessionPlanRow, "scheduled_on" | "scheduled_time">>(
  rows: readonly T[],
): T[] {
  return rows.filter(isPlanned).sort(byPlannedWhen);
}

/** Planned sessions whose evening has gone by without being played, oldest first: the "Did these happen?" strip. */
export function missedSessions<T extends SessionState & Pick<SessionPlanRow, "scheduled_on" | "scheduled_time">>(
  rows: readonly T[],
  today: string,
): T[] {
  return rows.filter((r) => isMissed(r, today)).sort(byPlannedWhen);
}

function byPlannedWhen(
  a: Pick<SessionPlanRow, "scheduled_on" | "scheduled_time">,
  b: Pick<SessionPlanRow, "scheduled_on" | "scheduled_time">,
): number {
  return (a.scheduled_on ?? "").localeCompare(b.scheduled_on ?? "") || (a.scheduled_time ?? "").localeCompare(b.scheduled_time ?? "");
}

export type EveningStatus = "regular" | "proposed" | "confirmed";

export interface ScheduledEvening {
  /** The session id, or `regular:<date>` for a computed evening. */
  key: string;
  date: string;
  /** HH:mm[:ss] wall-clock, or null. */
  time: string | null;
  durationMinutes: number | null;
  /** The session's own title; a regular evening without one carries the rhythm's. Null: untitled, show a placeholder. */
  title: string | null;
  notes: string | null;
  status: EveningStatus;
  /** How many players must say yes; a plan that sets none needs one. */
  minAttendance: number;
  /**
   * The session row behind it. For a regular evening, only the 'regular' row that renamed it; null when it
   * carries the rhythm's title (answered by absences, not RSVPs).
   */
  session: SessionPlanRow | null;
  /** A regular evening the DM cancelled (`cadence.skipped_dates`). Only listed when asked for; Restore removes it. */
  skipped: boolean;
}

export function regularEvening(
  cadence: SessionCadence,
  date: string,
  renamedBy: SessionPlanRow | null = null,
): ScheduledEvening {
  return {
    key: `regular:${date}`,
    date,
    time: cadence.start_time,
    durationMinutes: cadence.duration_minutes,
    title: renamedBy?.title ?? cadence.title,
    notes: renamedBy?.schedule_note ?? null,
    status: "regular",
    minAttendance: 1,
    session: renamedBy,
    skipped: cadence.skipped_dates.includes(date),
  };
}

/**
 * The regular evenings a session stands in for: moved (a planned row on another day) or already played or
 * started. A regular evening is never listed twice, so these are not computed again. A 'regular' planned row only
 * renamed its evening, so that one is still there.
 */
export function handledRegularDates(rows: readonly SessionPlanRow[]): Set<string> {
  return new Set(
    rows.flatMap((r) => (r.replaces_date && !(isPlanned(r) && r.schedule_status === "regular") ? [r.replaces_date] : [])),
  );
}

function plannedEvening(row: SessionPlanRow & { scheduled_on: string }): ScheduledEvening {
  return {
    key: row.id,
    date: row.scheduled_on,
    time: row.scheduled_time,
    durationMinutes: row.duration_minutes,
    title: row.title,
    notes: row.schedule_note,
    status: row.schedule_status === "confirmed" ? "confirmed" : "proposed",
    minAttendance: row.min_attendance ?? 1,
    session: row,
    skipped: false,
  };
}

const byWhen = (a: ScheduledEvening, b: ScheduledEvening) =>
  a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "");

/**
 * Every evening from `from` to `to` (inclusive), soonest first: the cadence's regular evenings less any a session
 * took over (moved, played), plus every planned session. `to` null with `limit` asks for the next few however far
 * out. Cancelled regular evenings are left out unless `includeSkipped`, which lists them flagged `skipped`.
 */
export function scheduledEvenings(
  cadence: SessionCadence | null | undefined,
  rows: readonly SessionPlanRow[],
  from: string,
  to: string | null,
  limit = Number.POSITIVE_INFINITY,
  includeSkipped = false,
): ScheduledEvening[] {
  const handled = handledRegularDates(rows);
  const renamed = new Map(
    rows.flatMap((r) => (isPlanned(r) && r.schedule_status === "regular" && r.replaces_date ? [[r.replaces_date, r] as const] : [])),
  );
  // Ask for enough regular evenings that the ones left out cannot starve the limit.
  const spare = handled.size + (includeSkipped ? 0 : (cadence?.skipped_dates.length ?? 0));
  const regular = cadence
    ? eveningsBetween(cadence, from, to, limit === Number.POSITIVE_INFINITY ? limit : limit + spare)
        .filter((d) => !handled.has(d))
        .map((d) => regularEvening(cadence, d, renamed.get(d) ?? null))
        .filter((e) => includeSkipped || !e.skipped)
    : [];
  // A 'regular' row only ever names an evening of the rhythm; one the rhythm has since dropped names nothing and
  // shows nowhere.
  const planned = rows.flatMap((r) =>
    isPlanned(r) && r.schedule_status !== "regular" && r.scheduled_on !== null && r.scheduled_on >= from && (to === null || r.scheduled_on <= to)
      ? [plannedEvening({ ...r, scheduled_on: r.scheduled_on })]
      : [],
  );
  return [...regular, ...planned].sort(byWhen).slice(0, limit);
}

/**
 * What renaming a regular evening writes. The rhythm's own title (or none) needs no row, so it removes the
 * rename; a stored copy of the rhythm's title would pin it against the DM's next change of the rhythm.
 */
export type RenameWrite =
  | { kind: "none" }
  | { kind: "create"; title: string }
  | { kind: "update"; id: string; title: string }
  | { kind: "delete"; id: string };

export function renameWrite(evening: ScheduledEvening, title: string, cadence: SessionCadence): RenameWrite {
  const next = title.trim();
  const own = evening.session;
  if (next === "" || next === cadence.title) return own ? { kind: "delete", id: own.id } : { kind: "none" };
  if (!own) return { kind: "create", title: next };
  return next === own.title ? { kind: "none" } : { kind: "update", id: own.id, title: next };
}

/** The row a `{ kind: "create" }` rename inserts: the regular evening, named. */
export function renamedEveningInsert(evening: ScheduledEvening, title: string): SessionPlanInsert {
  return {
    title,
    scheduled_on: evening.date,
    scheduled_time: evening.time,
    duration_minutes: evening.durationMinutes,
    schedule_status: "regular",
    replaces_date: evening.date,
  };
}

/**
 * Bringing a moved regular evening back. Its row goes, unless it carries a name of its own: then it stays, as
 * the evening's rename, on the evening it replaced. Null means delete the row. (A cancelled regular evening is
 * restored by removing its date from `cadence.skipped_dates`, not through a row.)
 */
export function restoreUpdate(
  row: Pick<SessionPlanRow, "replaces_date" | "title">,
  cadence: SessionCadence | null | undefined,
): SessionPlanUpdate | null {
  if (!cadence || !row.replaces_date || !row.title || row.title === cadence.title) return null;
  return {
    schedule_status: "regular",
    scheduled_on: row.replaces_date,
    scheduled_time: cadence.start_time,
    duration_minutes: cadence.duration_minutes,
  };
}

/** The next evening on or after `today`, regular or planned, or null. */
export function pickNextSession(
  cadence: SessionCadence | null | undefined,
  rows: readonly SessionPlanRow[],
  today: string,
): ScheduledEvening | null {
  return scheduledEvenings(cadence, rows, today, null, 1)[0] ?? null;
}

/** The evening the table is settled on for today (a regular one, or a confirmed date), if any. */
export function todaysScheduledSession(
  cadence: SessionCadence | null | undefined,
  rows: readonly SessionPlanRow[],
  today: string,
): ScheduledEvening | null {
  return scheduledEvenings(cadence, rows, today, today).find((e) => e.status !== "proposed") ?? null;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** "19:30 to 23:00"; null when the evening has no start time. Without a duration, just the start. */
export function sessionTimeRange(p: Pick<ScheduledEvening, "time" | "durationMinutes">): string | null {
  if (!p.time) return null;
  const [h, m] = p.time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  // Postgres `time` arrives as "19:30:00"; the clock reads "19:30".
  const start = `${pad(h)}:${pad(m)}`;
  const duration = p.durationMinutes;
  if (!duration || duration <= 0) return start;
  const end = (h * 60 + m + duration) % 1440;
  return `${start} to ${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** The ISO date `days` after `date` (before, when negative). */
export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * 86_400_000).toISOString().slice(0, 10);
}

/** Whole calendar days from `today` to `date` (both "YYYY-MM-DD"); negative when past. */
export function daysUntil(date: string, today: string): number {
  return Math.round(dayNumber(date) - dayNumber(today));
}

/** "today", "tomorrow", "in 6 days" (a past day reads as "today"; callers filter the past first). */
export function countdownLabel(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

interface AvailabilityRow {
  session_id: string;
  user_id: string;
  available: boolean;
}

/** How many players said yes, how many have answered, out of `playerCount`. */
export function rsvpTally(
  availability: readonly AvailabilityRow[],
  sessionId: string,
  playerCount: number,
): { yes: number; answered: number; total: number } {
  const rows = availability.filter((a) => a.session_id === sessionId);
  return { yes: rows.filter((r) => r.available).length, answered: rows.length, total: playerCount };
}

/** The user's own answer: true/false, or null when they have not answered. */
export function myRsvp(
  availability: readonly AvailabilityRow[],
  sessionId: string,
  userId: string | null | undefined,
): boolean | null {
  if (!userId) return null;
  const row = availability.find((a) => a.session_id === sessionId && a.user_id === userId);
  return row ? row.available : null;
}

/**
 * Who is coming to a regular evening: everyone who has not said they cannot.
 * There is no "yes" to give on a cadence, so `answered` counts the absences.
 */
export function absenceTally(
  absences: readonly { absent_on: string }[],
  date: string,
  playerCount: number,
): { yes: number; answered: number; total: number } {
  const out = absences.filter((a) => a.absent_on === date).length;
  return { yes: Math.max(0, playerCount - out), answered: out, total: playerCount };
}
