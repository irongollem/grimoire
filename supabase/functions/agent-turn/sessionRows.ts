// Rules about a conversation's own row and the play session it sits in, apart from the queries that fetch them.
import { toPlainText } from "../_shared/ai-prompt.ts";
import { parsePendingRoll } from "../_shared/agent/playerRoll.ts";
import type { Prologue } from "../_shared/agent/prologue.ts";
import { type CadenceRule, eveningsBetween } from "../_shared/cadence.ts";
import type { SessionRow } from "./turnTypes.ts";

type Row = Record<string, unknown>;

export function sessionRow(row: Row): SessionRow {
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    campaign_id: row.campaign_id as string,
    kind: row.kind as string,
    summary: (row.summary as string | null) ?? null,
    summary_through_seq: Number(row.summary_through_seq),
    campaign_session_id: (row.campaign_session_id as string | null) ?? null,
    pressure_clock_id: (row.pressure_clock_id as string | null) ?? null,
    party_member_id: (row.party_member_id as string | null) ?? null,
    opened_play_session: row.opened_play_session === true,
    left_at: (row.left_at as string | null) ?? null,
    updated_at: String(row.updated_at),
    // Anything this code did not write reads as nothing asked: a roll is never scored against a DC it cannot trust.
    pending_roll: parsePendingRoll(row.pending_roll),
    fight_encounter_id: (row.fight_encounter_id as string | null) ?? null,
    pursuit_encounter_id: (row.pursuit_encounter_id as string | null) ?? null,
    turn_started_at: (row.turn_started_at as string | null) ?? null,
    stop_requested_at: (row.stop_requested_at as string | null) ?? null,
  };
}

/** The next play session's number: one after the highest, or 1 for a campaign that has had none. */
export function nextSessionNumber(last: { number?: unknown } | null): number {
  return last && typeof last.number === "number" ? last.number + 1 : 1;
}

/** A row of the campaign's session log, as far as choosing tonight's evening needs it. */
export interface PlanRow {
  id: string;
  number: number | null;
  title: string | null;
  scheduled_on: string | null;
  scheduled_time: string | null;
  replaces_date: string | null;
  started_at: string | null;
  played_on: string | null;
}

/**
 * What the AI table starts when no session is running (#1437 t8): the evening planned for today, the earliest
 * if there are several, keeping its own number and title; else today's regular evening, when the rhythm has one
 * that is neither skipped nor moved away; else a new session numbered after the highest. The same record the app's
 * Start would begin, so a DM who planned tonight and sits down at the table gets one session, not two.
 */
export function tonightsStart(
  rows: readonly PlanRow[],
  cadence: (CadenceRule & { skipped_dates?: string[] | null }) | null,
  today: string,
): { p_session_id: string; p_number: number; p_title: string | null } | { p_cadence_date: string; p_number: number } | { p_number: number } {
  const next = nextSessionNumber(rows.reduce<{ number: number } | null>(
    (best, r) => (typeof r.number === "number" && (best === null || r.number > best.number) ? { number: r.number } : best),
    null,
  ));
  const plan = rows
    .filter((r) => r.scheduled_on === today && r.started_at === null && r.played_on === null)
    .sort((a, b) => (a.scheduled_time ?? "").localeCompare(b.scheduled_time ?? ""))[0];
  if (plan) return { p_session_id: plan.id, p_number: plan.number ?? next, p_title: plan.title };
  const regular = cadence !== null &&
    eveningsBetween(cadence, today, today).includes(today) &&
    !(cadence.skipped_dates ?? []).includes(today) &&
    !rows.some((r) => r.replaces_date === today);
  return regular ? { p_cadence_date: today, p_number: next } : { p_number: next };
}

/** The sitting `start_campaign_session` answered with (a row, or an array of one), and whether this call opened it rather than joined one already running. */
export function openedSession(data: unknown, running: readonly unknown[] | null): { id: string; opened: boolean } | null {
  const row = Array.isArray(data) ? data[0] : data;
  return row && typeof row.id === "string" ? { id: row.id, opened: (running ?? []).length === 0 } : null;
}

/** The opening scene, from the opening quest's entry beat; null when the campaign's story has already begun. */
export function prologueFrom(questId: string, beatId: string, beat: Row, turnsKept: number): Prologue | null {
  if (turnsKept > 0) return null;
  return {
    questId,
    beatId,
    beatTitle: (beat.title as string | null) ?? "",
    locationId: (beat.staged_at_location_id as string | null) ?? null,
    readAloud: toPlainText(beat.read_aloud as string | null),
  };
}
