/**
 * What newly arrived for a player while they were looking (#1299): the pure half of the quiet cards and the level
 * moment. Nothing here reads the network; the host feeds it each settled answer and shows what comes back.
 *
 * The first settled answer of a scope (a campaign, a character, a play-as preview) is the baseline: everything already
 * in it is backlog, which the Hearth lists and no pop-up announces. Only what arrives after is a moment.
 */

export interface ArrivalRow {
  kind: string;
  entity_id: string;
  revealed_at: string;
}

/** One reveal, once: the same thing revealed again later has a new `revealed_at` and so pops again. */
export function arrivalKey(row: ArrivalRow): string {
  return `${row.kind}:${row.entity_id}:${row.revealed_at}`;
}

export interface ArrivalsState<R extends ArrivalRow> {
  scope: string | null;
  baselined: boolean;
  /** Every key ever seen in this scope, so a refetch, a reconnect or a flap never announces one twice. */
  seen: ReadonlySet<string>;
  /** Arrived and not yet dismissed, oldest first. */
  queue: readonly R[];
}

export function emptyArrivals<R extends ArrivalRow>(scope: string | null = null): ArrivalsState<R> {
  return { scope, baselined: false, seen: new Set(), queue: [] };
}

/**
 * Fold one settled unread set into the state. `rows` is undefined while the data has not arrived; that changes nothing
 * (and never baselines an empty list that is only a loading one).
 */
export function trackArrivals<R extends ArrivalRow>(state: ArrivalsState<R>, scope: string, rows: readonly R[] | undefined): ArrivalsState<R> {
  const base = state.scope === scope ? state : emptyArrivals<R>(scope);
  if (rows === undefined) return base;
  if (!base.baselined) return { scope, baselined: true, seen: new Set(rows.map(arrivalKey)), queue: [] };

  const present = new Set(rows.map(arrivalKey));
  const seen = new Set(base.seen);
  const arrived = rows.filter((r) => !seen.has(arrivalKey(r)));
  for (const r of arrived) seen.add(arrivalKey(r));
  // Read somewhere else (or unshared) while it waited: it leaves the queue.
  const kept = base.queue.filter((r) => present.has(arrivalKey(r)));
  return { scope, baselined: true, seen, queue: [...kept, ...arrived].sort((a, b) => a.revealed_at.localeCompare(b.revealed_at)) };
}

/** The player touched them: they leave the queue and stay seen, so they stay unread on the Hearth without popping again. */
export function dismissArrivals<R extends ArrivalRow>(state: ArrivalsState<R>, keys: Iterable<string>): ArrivalsState<R> {
  const gone = new Set(keys);
  return { ...state, queue: state.queue.filter((r) => !gone.has(arrivalKey(r))) };
}

export interface LevelMember {
  id: string;
  name: string;
  /** The level the character holds, a level to spend included. */
  level: number;
  unspent_levels: number;
}

export interface LevelMoment {
  memberId: string;
  name: string;
  level: number;
}

export interface LevelsState {
  scope: string | null;
  baselined: boolean;
  /** The level each character held at the last settled answer. */
  known: ReadonlyMap<string, number>;
  queue: readonly LevelMoment[];
}

export function emptyLevels(scope: string | null = null): LevelsState {
  return { scope, baselined: false, known: new Map(), queue: [] };
}

/**
 * A level gained is an increase in a known character's level after the baseline, held to spend. Spending one changes no
 * level and withdraws a moment still waiting, as the DM taking it back does; undoing a spent level gives it back to spend
 * and is no gift. A character not seen before is a new character. A second level before the first was seen is one moment
 * carrying the newest number.
 */
export function trackLevels(state: LevelsState, scope: string, members: readonly LevelMember[] | undefined): LevelsState {
  const base = state.scope === scope ? state : emptyLevels(scope);
  if (members === undefined) return base;
  const known = new Map(members.map((m) => [m.id, m.level]));
  if (!base.baselined) return { scope, baselined: true, known, queue: [] };

  let queue = base.queue.filter((q) => members.some((m) => m.id === q.memberId && m.unspent_levels > 0 && m.level >= q.level));
  for (const m of members) {
    const before = base.known.get(m.id);
    if (before === undefined || m.level <= before || m.unspent_levels === 0) continue;
    queue = [...queue.filter((q) => q.memberId !== m.id), { memberId: m.id, name: m.name, level: m.level }];
  }
  return { scope, baselined: true, known, queue };
}

export function dismissLevel(state: LevelsState, memberId: string): LevelsState {
  return { ...state, queue: state.queue.filter((q) => q.memberId !== memberId) };
}
