import type { Tables } from "./database.generated.ts";

/**
 * Where a session sits in the plan (`campaign_sessions.schedule_status`): 'proposed' (players are asked),
 * 'confirmed' (it is on), 'regular' (a regular evening from the campaign's cadence, given a row because it was
 * renamed or played). A session that was never planned has none.
 */
export type ScheduleStatus = "proposed" | "confirmed" | "regular";

/**
 * The campaign session: one record from scheduled, through running, to played (#1437 t8).
 *
 * Not to be confused with `userMode` (the DM/Player lens). A planned evening is a session that has not started
 * yet; see `lib/sessions/sessionSchedule.ts` for the states. See `docs/session-mode.md`.
 *
 * What the columns mean beyond their type:
 * - `user_id`: whoever started or logged it. Any DM of the campaign may end it, since the policy is
 *   campaign-scoped: this is a record, not an ownership claim.
 * - `number` is the DM's own numbering; null for an unnumbered session (a test, a one-shot).
 * - `played_on` is the calendar day a session logged after the fact was played.
 * - `started_at` is null for a past session logged by hand, which was never run in the app.
 * - `ended_at` is null while it is running.
 * - `scheduled_on` (ISO date) and `scheduled_time` (HH:mm[:ss] or null) are the plan; both null-able together
 *   with `schedule_status`. `replaces_date` is the regular evening (from the cadence) this session stands in for:
 *   renamed, moved to `scheduled_on`, or played. `schedule_note` is the DM's note to the players.
 */
export type CampaignSession = Omit<Tables<"campaign_sessions">, "schedule_status"> & {
  schedule_status: ScheduleStatus | null;
};

/** The columns that make up a session's plan, which players read too (`get_player_sessions`). */
export type SessionPlanColumns = Pick<
  CampaignSession,
  | "scheduled_on"
  | "scheduled_time"
  | "duration_minutes"
  | "schedule_status"
  | "replaces_date"
  | "min_attendance"
  | "schedule_note"
>;

/**
 * A session as the schedule logic reads it: what the DM's row and a player's projection share. A player never
 * reads `campaign_sessions` directly, so everything in `lib/sessions/sessionSchedule.ts` takes this shape.
 */
export type SessionPlanRow = Pick<
  CampaignSession,
  "id" | "number" | "title" | "played_on" | "started_at" | "ended_at"
> &
  SessionPlanColumns;

/**
 * What the table is told about a planned evening (`campaign_sessions` row insert). `schedule_status` and
 * `scheduled_on` are required together; `replaces_date` names the regular evening this stands in for.
 */
export interface SessionPlanInsert {
  title?: string | null;
  number?: number | null;
  scheduled_on: string;
  scheduled_time?: string | null;
  duration_minutes?: number | null;
  schedule_status: ScheduleStatus;
  replaces_date?: string | null;
  min_attendance?: number | null;
  schedule_note?: string | null;
}

/**
 * What the table may be told about a session's plan after the fact. Moving it to another day writes
 * `scheduled_on`; taking it off the plan writes `schedule_status: null` together with `scheduled_on: null`.
 */
export type SessionPlanUpdate = Partial<SessionPlanInsert>;

/**
 * What a player may know of the running session, from `get_player_session_state`. The function's generated return
 * type marks every column non-null, which a table-returning function cannot say; the nullability here is the
 * table's own.
 */
export type PlayerSessionState = Pick<CampaignSession, "started_at" | "number" | "title"> & {
  is_running: boolean;
  session_id: string | null;
};

/**
 * A session as players read it, from `get_player_sessions`: label, dates and the plan (nullability as on
 * `campaign_sessions`).
 */
export type PlayerSessionLabel = SessionPlanRow;
