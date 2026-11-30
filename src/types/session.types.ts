import type { Tables } from "./database.generated.ts";

/**
 * The campaign session — the stretch of real time in which a DM is running the
 * game for players who are present.
 *
 * Not to be confused with `session_proposals` (scheduling: which evening the
 * table has agreed on) or with `userMode` (the DM/Player lens). This is the
 * live one: started, running, ended. See `docs/session-mode.md`.
 *
 * What the columns mean beyond their type:
 * - `user_id`: whoever started or logged it. Any DM of the campaign may end it, since the policy is
 *   campaign-scoped: this is a record, not an ownership claim.
 * - `number` is the DM's own numbering; null for an unnumbered session (a test, a one-shot).
 * - `played_on` is the calendar day a session logged after the fact was played.
 * - `started_at` is null for a past session logged by hand, which was never run in the app.
 * - `ended_at` is null while it is running.
 */
export type CampaignSession = Tables<"campaign_sessions">;

/**
 * What a player may know of the running session, from `get_player_session_state`. The function's generated return
 * type marks every column non-null, which a table-returning function cannot say; the nullability here is the
 * table's own.
 */
export type PlayerSessionState = Pick<CampaignSession, "started_at" | "number" | "title"> & {
  is_running: boolean;
  session_id: string | null;
};

/** A session as players label it, from `get_player_sessions` (nullability as on `campaign_sessions`). */
export type PlayerSessionLabel = Pick<
  CampaignSession,
  "id" | "number" | "title" | "played_on" | "started_at" | "ended_at"
>;
