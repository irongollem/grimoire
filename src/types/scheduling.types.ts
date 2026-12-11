import type { Tables, TablesInsert } from "./database.generated.ts";

/** 'regular': the row only renames its own regular evening (`replaces_date` = `proposed_date`). */
export type SessionStatus = 'proposed' | 'confirmed' | 'cancelled' | 'regular';

/**
 * A `session_proposals` row. `proposed_date` is an ISO date (YYYY-MM-DD), `proposed_time` HH:mm or null.
 * `session_id` is the logged session this scheduled evening became (`campaign_sessions.id`); null until it was
 * started. `replaces_date` is the regular evening (from the campaign's cadence) this row stands in for: moved to
 * `proposed_date`, or cancelled; null for an evening added outside the cadence. See `session_cadences` (#1213).
 *
 * What the columns mean beyond their type:
 * - `proposed_date`: ISO date string YYYY-MM-DD.
 */
export type SessionProposal = Omit<Tables<"session_proposals">, "status"> & { status: SessionStatus };

export type SessionProposalInsert = Omit<
  TablesInsert<"session_proposals">,
  "id" | "user_id" | "created_at" | "updated_at" | "replaces_date" | "status"
> & {
  status: SessionStatus;
  replaces_date?: string | null;
};
export type SessionProposalUpdate = Partial<Omit<SessionProposalInsert, 'campaign_id'>>;

export type SessionAvailability = Tables<"session_availability">;

export interface SessionAvailabilityUpsert {
  session_proposal_id: string;
  campaign_id: string;
  available: boolean;
}

/**
 * A campaign's regular rhythm (#1213). One per campaign; evenings are computed from it.
 * `weekday` is the ISO weekday (1 = Monday ... 7 = Sunday); `week_of_month` is monthly only: 1-4, or -1 for the
 * last; `start_time` is HH:mm[:ss] wall-clock.
 */
export type SessionCadence = Omit<Tables<"session_cadences">, "repeat"> & { repeat: "weekly" | "monthly" };

export type SessionCadenceInput = Pick<
  SessionCadence,
  "repeat" | "every_weeks" | "weekday" | "week_of_month" | "start_time" | "duration_minutes" | "title" | "starts_on" | "ends_on"
>;

/** "I can't make it" on a regular evening, said by the player unasked. */
export type SessionAbsence = Tables<"session_absences">;
