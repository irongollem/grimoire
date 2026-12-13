import type { SessionCadence } from "@/types/scheduling.types";
import type { SessionPlanRow } from "@/types/session.types";
import { eveningsBetween } from "@edge-shared/cadence.ts";
import { nextSessionNumber } from "./sessionPrefill";
import { addDays, handledRegularDates, isPlanned } from "./sessionSchedule";

/**
 * What "Start session" can start, and which one it offers first (#1437 t8). Pure: the dialog and the dashboard
 * widget both ask this, so they cannot disagree about "today's session".
 *
 * | Case                                                                    | Default                     |
 * | ----------------------------------------------------------------------- | --------------------------- |
 * | planned row, confirmed or regular, from yesterday to today + 7          | the earliest such           |
 * | only a 'proposed' row in that window                                    | the earliest such (starting it confirms it) |
 * | planned row before yesterday, never played                              | offered, never the default  |
 * | planned row more than 7 days ahead (a table that meets early)           | offered, never the default  |
 * | computed regular evening, no row, not skipped, today or yesterday       | that evening (p_cadence_date) |
 * | none                                                                    | a new session               |
 *
 * The number stays a stored label: a row's own number, else the highest over EVERY row plus one. Titles are the
 * row's own (blank for a new session or a regular evening); nothing links by title equality any more.
 */

export type StartCandidate =
  | {
      kind: "session";
      key: string;
      /** `p_session_id` */
      sessionId: string;
      session: SessionPlanRow;
      date: string;
      number: number | null;
      title: string | null;
      caption: string;
    }
  | {
      kind: "cadence";
      key: string;
      /** `p_cadence_date` */
      cadenceDate: string;
      date: string;
      number: number | null;
      title: string | null;
      caption: string;
    }
  | { kind: "new"; key: "new"; number: number | null; title: null; caption: string };

export interface StartTarget {
  /** Every choice, the default first among them; a new session is always last. */
  candidates: StartCandidate[];
  default: StartCandidate;
}

/** How far ahead a planned row still counts as "this evening's". */
const WINDOW_DAYS = 7;

const WEEKDAY_DAY_MONTH = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "Thursday 17 December", from an ISO date. */
export function formatStartDay(date: string): string {
  return WEEKDAY_DAY_MONTH.format(new Date(`${date}T00:00:00Z`)).replace(",", "");
}

export function pickStartTarget(input: {
  /** Every row of the campaign's session log, planned and held. */
  rows: readonly SessionPlanRow[];
  cadence: SessionCadence | null | undefined;
  /** Local "YYYY-MM-DD". */
  today: string;
}): StartTarget {
  const { rows, cadence, today } = input;
  const yesterday = addDays(today, -1);
  const horizon = addDays(today, WINDOW_DAYS);
  const next = nextSessionNumber(rows);

  const sessionCandidate = (row: SessionPlanRow & { scheduled_on: string }): StartCandidate => ({
    kind: "session",
    key: row.id,
    sessionId: row.id,
    session: row,
    date: row.scheduled_on,
    number: row.number ?? next,
    title: row.title,
    caption: `${row.schedule_status === "proposed" ? "Proposed" : "Scheduled"} for ${formatStartDay(row.scheduled_on)}`,
  });

  const planned = rows
    .flatMap((r) => (isPlanned(r) && r.scheduled_on !== null ? [{ ...r, scheduled_on: r.scheduled_on }] : []))
    .sort((a, b) => a.scheduled_on.localeCompare(b.scheduled_on) || (a.scheduled_time ?? "").localeCompare(b.scheduled_time ?? ""));
  const inWindow = planned.filter((r) => r.scheduled_on >= yesterday && r.scheduled_on <= horizon);
  const past = planned.filter((r) => r.scheduled_on < yesterday);
  const ahead = planned.filter((r) => r.scheduled_on > horizon);

  const handled = handledRegularDates(rows);
  const skipped = new Set(cadence?.skipped_dates ?? []);
  const cadenceCandidates: StartCandidate[] = cadence
    ? eveningsBetween(cadence, yesterday, today)
        // A 'regular' planned row sits on its own date as a session candidate already.
        .filter((d) => !handled.has(d) && !skipped.has(d) && !inWindow.some((r) => r.replaces_date === d))
        .map((d) => ({
          kind: "cadence" as const,
          key: `cadence:${d}`,
          cadenceDate: d,
          date: d,
          number: next,
          title: null,
          caption: `Your regular evening, ${formatStartDay(d)}`,
        }))
    : [];

  const fresh: StartCandidate = { kind: "new", key: "new", number: next, title: null, caption: "A new session" };

  const eligible = [
    ...inWindow.filter((r) => r.schedule_status !== "proposed").map(sessionCandidate),
    ...cadenceCandidates,
  ].sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || (a.kind === "session" ? -1 : 1));
  const proposed = inWindow.filter((r) => r.schedule_status === "proposed").map(sessionCandidate);
  const late = past.map(sessionCandidate);

  // A settled evening first; else the evening the DM asked the party about. A plan the DM made and then starts
  // is that plan: defaulting to a fresh session here was t8's double record all over again (#1437 review).
  const first = eligible[0] ?? proposed[0];
  const offered = [...eligible, ...proposed, ...late, ...ahead.map(sessionCandidate)];
  return { candidates: [...offered, fresh], default: first ?? fresh };
}

/**
 * What starting this candidate sends: its number and title, and which planned row (`sessionId`) or regular
 * evening (`cadenceDate`) it is. Every start goes through this, so none makes a second row beside a scheduled one.
 */
export function startOptionsOf(c: StartCandidate): {
  number: number | null;
  title: string | null;
  sessionId?: string;
  cadenceDate?: string;
} {
  const label = { number: c.number, title: c.title };
  if (c.kind === "session") return { ...label, sessionId: c.sessionId };
  if (c.kind === "cadence") return { ...label, cadenceDate: c.cadenceDate };
  return label;
}

function dateOf(c: StartCandidate): string {
  return c.kind === "new" ? "" : c.date;
}
