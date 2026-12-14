import type { Tables } from "./database.generated.ts";

/**
 * A player's answer to "can you make it?" for one planned session (`campaign_sessions.id`). One row per
 * (session, player). A regular evening has no row to answer, so it is answered by `SessionAbsence`.
 */
export type SessionAvailability = Tables<"session_availability">;

export interface SessionAvailabilityUpsert {
  session_id: string;
  campaign_id: string;
  available: boolean;
}

/**
 * A campaign's regular rhythm (#1213). One per campaign; evenings are computed from it.
 * `weekday` is the ISO weekday (1 = Monday ... 7 = Sunday); `week_of_month` is monthly only: 1-4, or -1 for the
 * last; `start_time` is HH:mm[:ss] wall-clock. `skipped_dates` are regular evenings the DM cancelled (a deviation
 * of the rule, so it lives on the rule); a moved or named evening is a session row with `replaces_date` instead.
 */
export type SessionCadence = Omit<Tables<"session_cadences">, "repeat"> & { repeat: "weekly" | "monthly" };

export type SessionCadenceInput = Pick<
  SessionCadence,
  "repeat" | "every_weeks" | "weekday" | "week_of_month" | "start_time" | "duration_minutes" | "title" | "starts_on" | "ends_on"
>;

/** "I can't make it" on a regular evening, said by the player unasked. */
export type SessionAbsence = Tables<"session_absences">;
