/*
 * The story of the borders, written backwards from today over the cells (cells.ts): who held each cell from when. Every
 * cell's last holder is its realm of today, so the end is fixed whatever is told before it: a realm grows ring by ring
 * from its seat, perhaps one splits from another and one falls, and a few border cells change hands or are still
 * fought over. All randomness is keyed by the lattice position of a cell's settlement or a realm's seat.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { pairKey, type CellLine, type Cells } from "@/mapwright/lib/land/cells";
import type { Held } from "@/mapwright/lib/land/holds";
import { realmName } from "@/mapwright/lib/land/names";
import { latticeOf } from "@/mapwright/lib/land/nodes";
import { REALM_SPREAD, REALMS_FROM } from "@/mapwright/lib/land/realms";
import type {
  LandAlong,
  LandCell,
  LandEvent,
  LandGrid,
  LandRealm,
  LandRealmSpan,
  LandSettlement,
  LandStrip,
} from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

/** The year by which realms have their land, and the most pictures of itself a realm grows through. */
const GROWN_BY = 0.72;
const GROWN_LATEST = 0.94;
const STAGES_MOST = 4;
/** A strip is hatched from a little before its take until a while after. */
const LEAD = 0.05;
const LATELY = 0.1;
/** Years after a fall before the fort on its front is a ruin. */
const RUIN_AFTER = 0.12;
/** Corners of the land tried for a fallen realm before the story goes without one. */
const FALLS_TRIED = 8;
const EVENTS_FROM = 0.6;
/** The last tick before today: a change after it would last no time to be seen. */
const EVENTS_TO = 31 / 32;
/** Segments two realms, or a cell and its rival, must share for there to be a front at all. */
const LEAST_SHARED = 4;
/** A split later than this leaves the child no years to grow in. */
const SPLIT_LATEST = 0.9;
const ROLES = ["take", "dispute", "take", "take", "dispute", "take"] as const;

const ST = {
  stage: stage("land.history.stage"),
  take: stage("land.history.take"),
  dispute: stage("land.history.dispute"),
  fall: stage("land.history.fall"),
  split: stage("land.history.split"),
};

/** The shares of the years a change can fall on. So every state of the map lasts a 32nd of them, long enough to be seen. */
const TICKS = 32;

/** Years snap up to the next tick, so that equal times are equal and no two states are a blink apart. */
export function tick(t: number): number {
  return Math.ceil(t * TICKS - 1e-9) / TICKS;
}

export interface StoryInput {
  grid: LandGrid;
  seed: Seed;
  /** 0..1, above 0. */
  contest: number;
  cells: Cells;
  held: Held;
  realms: readonly LandRealm[];
  settlements: readonly LandSettlement[];
}

/** A fort the story would like: the event it belongs to, and the nodes of the line it guards. */
export interface FortAsk {
  event: Extract<LandEvent, { kind: "take" | "dispute" | "fall" }>;
  line: number[];
  born: number;
  ruined?: number;
}

export interface Story {
  cells: LandCell[];
  /** The realm that fell, when one did. */
  gone?: LandRealmSpan;
  strips: LandStrip[];
  events: LandEvent[];
  forts: FortAsk[];
}

interface Split {
  child: number;
  mother: number;
  at: number;
}

interface Fall {
  host: number;
  /** The fallen realm's seat cell first. */
  cells: number[];
  at: number;
  from: number;
}

export function storyOf(input: StoryInput): Story {
  const split = splitOf(input);
  // A split whose mother cannot reach the child's home in time never happened, and neither did a split or a fall that
  // would leave a realm cut in two: the next fall is tried, then none.
  for (const told of split ? [split, null] : [null]) {
    for (const fall of [...fallsOf(input, told), null]) {
      const story = toldWith(input, told, fall);
      if (story) return story;
    }
  }
  return toldWith(input, null, null, true) as Story;
}

const latticeAt = (input: StoryInput, cell: number): [number, number] => latticeOf(input.grid, input.cells.nodes[cell]);
const roll = (input: StoryInput, st: ReturnType<typeof stage>, cell: number, extra = 0): number => {
  const [x, y] = latticeAt(input, cell);
  return rand01(input.seed, st, x, y, extra);
};

/** The youngest realm of today with an older neighbour, and that neighbour as its mother; or none. */
function splitOf(input: StoryInput): Split | null {
  const { realms, cells, held, contest } = input;
  const R = realms.length;
  const shared = realms.map(() => realms.map(() => 0));
  for (const line of cells.lines.values()) {
    const a = cells.cells[line.a].owner;
    const b = cells.cells[line.b].owner;
    if (a === b) continue;
    shared[a][b] += line.shared;
    shared[b][a] += line.shared;
  }
  const parted = new Set<number>();
  for (const line of cells.lines.values()) {
    if (held.pairs.has(pairKey(line.a, line.b))) {
      const a = cells.cells[line.a].owner;
      const b = cells.cells[line.b].owner;
      parted.add(a * R + b);
      parted.add(b * R + a);
    }
  }
  const older = (a: number, b: number): boolean => realms[a].born < realms[b].born || (realms[a].born === realms[b].born && a < b);
  const youngest = realms.map((_, r) => r).sort((a, b) => (older(a, b) ? 1 : -1));
  for (const child of youngest) {
    let mother = -1;
    for (let r = 0; r < R; r++) {
      if (r === child || !older(r, child) || shared[child][r] < LEAST_SHARED || parted.has(child * R + r)) continue;
      if (mother < 0 || shared[child][r] > shared[child][mother]) mother = r;
    }
    if (mother < 0) continue;
    if (roll(input, ST.split, child) >= contest * 0.7) return null;
    const at = tick(Math.max(tick(realms[child].born) + 0.06, 0.56 + 0.16 * roll(input, ST.split, child, 1)));
    return at > SPLIT_LATEST ? null : { child, mother, at };
  }
  return null;
}

/** Breadth first from `roots` over the cells of `ground`: how far each is, and by which cell it is reached. */
function reach(cells: Cells, ground: ReadonlySet<number>, roots: readonly number[]) {
  const depth = new Map<number, number>(roots.map((c) => [c, 0]));
  const parent = new Map<number, number>();
  const queue = [...roots];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    for (const to of cells.neighbours[at]) {
      if (!ground.has(to) || depth.has(to)) continue;
      depth.set(to, (depth.get(at) as number) + 1);
      parent.set(to, at);
      queue.push(to);
    }
  }
  return { depth, parent };
}

/**
 * The year a realm claims each cell of its ground: a ring of cells at a time, at most `STAGES_MOST` rings between
 * `first` and `end`. A held cell, and the way to it, is claimed at once.
 */
function growth(input: StoryInput, realm: number, ground: ReadonlySet<number>, roots: readonly number[], first: number, end: number) {
  const { depth, parent } = reach(input.cells, ground, roots);
  const deepest = Math.max(0, ...depth.values());
  const stages = Math.min(STAGES_MOST, deepest);
  const atOnce = new Set<number>();
  for (const cell of ground) {
    if (!input.held.cells.has(cell)) continue;
    for (let c: number | undefined = cell; c !== undefined; c = parent.get(c)) atOnce.add(c);
  }
  const when = new Map<number, number>();
  for (const cell of ground) {
    const d = depth.get(cell) ?? deepest;
    const s = d === 0 || atOnce.has(cell) || stages === 0 ? 0 : 1 + Math.floor(((d - 1) * stages) / deepest);
    const late = 0.5 * (roll(input, ST.stage, realm, s) - 0.5);
    when.set(cell, s === 0 ? first : tick(first + ((end - first) * (s - 0.5 + late)) / stages));
  }
  return { when, parent };
}

/**
 * At most one realm of the past: a corner of a large realm of today that once stood alone. The corners it could be,
 * the best first; none where the dial says nothing fell.
 */
function fallsOf(input: StoryInput, split: Split | null): Fall[] {
  const { cells, realms, settlements, held, contest } = input;
  const seats = new Set(realms.map((r) => r.seat));
  const byId = new Map(settlements.map((s) => [s.id, s]));
  const found: { cell: number; host: number; tier: number; draw: number; depth: Map<number, number> }[] = [];
  for (let host = 0; host < realms.length; host++) {
    if (host === split?.child) continue;
    const own = new Set(cells.cells.flatMap((c, k) => (c.owner === host ? [k] : [])));
    if (own.size < 5) continue;
    const { depth } = reach(cells, own, [host]);
    for (const cell of own) {
      const settlement = byId.get(cells.cells[cell].of) as LandSettlement;
      const tier = settlement.tier;
      if (cell < realms.length || held.cells.has(cell) || (depth.get(cell) ?? 0) < 2) continue;
      if (tier < 1 || tier > 2 || seats.has(settlement.id)) continue;
      found.push({ cell, host, tier, draw: roll(input, ST.fall, cell), depth });
    }
  }
  found.sort((a, b) => b.tier - a.tier || b.draw - a.draw || a.cell - b.cell);
  if (found.length === 0 || roll(input, ST.fall, found[0].cell, 1) >= contest * 0.9) return [];
  return found.slice(0, FALLS_TRIED).map((corner) => fallAt(input, corner));
}

function fallAt(input: StoryInput, { cell, host, depth }: { cell: number; host: number; depth: Map<number, number> }): Fall {
  const { cells, settlements, held } = input;
  const byId = new Map(settlements.map((s) => [s.id, s]));
  const far = depth.get(cell) as number;
  const beside = cells.neighbours[cell]
    .filter((c) => cells.cells[c].owner === host && (depth.get(c) ?? 0) >= far && !held.cells.has(c))
    .sort((a, b) => sharedOf(cells, cell, b) - sharedOf(cells, cell, a) || a - b)
    .slice(0, 2);
  const at = tick(0.62 + 0.24 * roll(input, ST.fall, cell, 2));
  const born = (byId.get(cells.cells[cell].of) as LandSettlement).born;
  const from = tick(Math.min(at - 0.15, Math.max(REALMS_FROM, REALMS_FROM + REALM_SPREAD * born)));
  return { host, cells: [cell, ...beside], at, from };
}

const sharedOf = (cells: Cells, a: number, b: number): number => cells.lines.get(pairKey(a, b))?.shared ?? 0;

/** The lines where cell `p` meets any of `others`: what they add up to, and the nodes on `p`'s side. */
function front(cells: Cells, p: number, others: readonly number[]) {
  const sum = { shared: 0, natural: 0, river: 0, ridge: 0, pass: 0 };
  const nodes = new Set<number>();
  for (const q of others) {
    const line: CellLine | undefined = cells.lines.get(pairKey(p, q));
    if (!line) continue;
    sum.shared += line.shared;
    sum.natural += line.natural;
    sum.river += line.river;
    sum.ridge += line.ridge;
    sum.pass += line.pass;
    for (let i = 0; i < line.segments.length; i += 2) {
      const u = line.segments[i];
      nodes.add(cells.cell[u] === p ? u : line.segments[i + 1]);
    }
  }
  const along: LandAlong = sum.pass > 0 ? "pass" : sum.river > sum.ridge ? "river" : "march";
  return { ...sum, along, line: [...nodes].sort((a, b) => a - b) };
}

/** The connected lots of the cells `of` gives a value of 0 or more, joined where two neighbours share it. */
function lots(cells: Cells, of: (cell: number) => number): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  cells.cells.forEach((_, start) => {
    const value = of(start);
    if (value < 0 || seen.has(start)) return;
    seen.add(start);
    const lot = [start];
    for (let i = 0; i < lot.length; i++) {
      for (const to of cells.neighbours[lot[i]]) {
        if (seen.has(to) || of(to) !== value) continue;
        seen.add(to);
        lot.push(to);
      }
    }
    out.push(lot);
  });
  return out;
}

/**
 * Whether every realm is in one piece at every state: each lot it holds reaches ground that is its own today, and no
 * two lots the same lot of today's shape. So a realm is in pieces only where today's is (the sea divides it). A fallen
 * realm, `gone`, has no ground today and is one lot.
 */
function inOnePiece(cells: Cells, holdings: readonly { from: number; realm: number }[][], gone: number): boolean {
  const today = new Map<number, number>();
  lots(cells, (c) => cells.cells[c].owner).forEach((lot, i) => lot.forEach((c) => today.set(c, i)));
  for (const at of new Set(holdings.flatMap((h) => h.map((x) => x.from)))) {
    const holder = holdings.map((h) => h.reduce((realm, x) => (x.from <= at ? x.realm : realm), -1));
    const reached = new Set<string>();
    for (const lot of lots(cells, (c) => holder[c])) {
      const realm = holder[lot[0]];
      const own = lot.find((c) => cells.cells[c].owner === realm);
      if (own === undefined && realm !== gone) return false;
      const key = `${realm}:${own === undefined ? "" : today.get(own)}`;
      if (reached.has(key)) return false;
      reached.add(key);
    }
  }
  return true;
}

/**
 * Null when the split or the fall cannot be told: the mother never reaches the child's home in time, or a realm would
 * be cut in two. `anyhow` tells it regardless, for a land whose plain growth is all there is left to tell.
 */
function toldWith(input: StoryInput, split: Split | null, fall: Fall | null, anyhow = false): Story | null {
  const { cells, realms, held, contest } = input;
  const R = realms.length;
  const fallen = new Set(fall?.cells);
  const first = realms.map((r) => tick(r.born));
  if (split) first[split.child] = split.at;
  const holdings: { from: number; realm: number }[][] = cells.cells.map(() => []);
  const handed: number[] = [];
  const events: LandEvent[] = [];
  const strips: LandStrip[] = [];
  const forts: FortAsk[] = [];

  const groundOfRealm = (r: number): Set<number> =>
    new Set(cells.cells.flatMap((c, k) => (c.owner === r && !fallen.has(k) ? [k] : [])));
  const endOf = (r: number): number => Math.max(first[r], Math.min(GROWN_LATEST, Math.max(GROWN_BY, first[r] + 0.2)));
  for (let r = 0; r < R; r++) {
    if (r === split?.child) continue;
    const ground = groundOfRealm(r);
    const childs = split?.mother === r ? [...groundOfRealm(split.child)].filter((c) => !held.cells.has(c)) : [];
    for (const c of childs) ground.add(c);
    const { when, parent } = growth(input, r, ground, [r], first[r], endOf(r));
    for (const [cell, from] of when) {
      if (cells.cells[cell].owner === r) holdings[cell].push({ from, realm: r });
    }
    if (!split || split.mother !== r) continue;
    // The mother hurries to the child's home: on the ring-a-time years alone it would rarely be there before the split.
    const latest = Math.floor((split.at - 0.04) * TICKS) / TICKS;
    const hurried = new Set<number>();
    for (let c: number | undefined = split.child; c !== undefined; c = parent.get(c)) hurried.add(c);
    if (!parent.has(split.child) || !childs.includes(split.child)) return null;
    for (const c of childs.sort((a, b) => a - b)) {
      const due = when.get(c) as number;
      const from = hurried.has(c) ? Math.min(due, latest) : due;
      if (from > latest) continue;
      handed.push(c);
      holdings[c].unshift({ from, realm: r });
    }
  }
  if (split) {
    const { child, at } = split;
    const end = Math.min(GROWN_LATEST, Math.max(GROWN_BY + 0.08, at + 0.15));
    const { when } = growth(input, child, groundOfRealm(child), handed, at, end);
    for (const [cell, from] of when) holdings[cell].push({ from, realm: child });
    events.push({ kind: "split", at, realm: child, from: split.mother, cells: [...handed] });
  }

  let gone: LandRealmSpan | undefined;
  if (fall) {
    const { host, at, from } = fall;
    const name = realmName(input.seed, R, new Set(realms.map((r) => r.name)));
    gone = { id: R, name, seat: cells.cells[fall.cells[0]].of, from, until: at, tone: R };
    fall.cells.forEach((cell, i) => {
      holdings[cell] = [
        { from: i === 0 ? from : tick(from + 0.05), realm: R },
        { from: at, realm: host },
      ];
    });
    const event: LandEvent = { kind: "fall", at, realm: R, to: host, cells: [...fall.cells] };
    events.push(event);
    // The front: where a cell of the fallen realm lay longest against the land that took it.
    const beyond = (p: number) => cells.neighbours[p].filter((q) => cells.cells[q].owner === host && !fallen.has(q));
    const faces = fall.cells.map((p) => ({ p, ...front(cells, p, beyond(p)) })).sort((a, b) => b.shared - a.shared || a.p - b.p);
    const face = faces[0];
    if (face.shared > 0) {
      const born = tick(at - LEAD);
      strips.push({ cell: face.p, from: born, until: tick(at + LATELY), between: [R, host], line: face.line });
      forts.push({ event, line: face.line, born, ruined: tick(at + RUIN_AFTER) });
    }
  }

  if (!anyhow && !inOnePiece(cells, holdings, R)) return null;

  // Takes and disputes, the fronts most worth fighting over first.
  const passed = new Set(handed);
  const ranked: { p: number; rival: number; q: number; face: ReturnType<typeof front>; rank: number }[] = [];
  cells.cells.forEach(({ owner }, p) => {
    if (p < R || held.cells.has(p) || fallen.has(p) || passed.has(p)) return;
    const shared = realms.map(() => 0);
    for (const q of cells.neighbours[p]) {
      const other = cells.cells[q].owner;
      if (other !== owner) shared[other] += sharedOf(cells, p, q);
    }
    let rival = -1;
    for (let r = 0; r < R; r++) if (shared[r] >= LEAST_SHARED && (rival < 0 || shared[r] > shared[rival])) rival = r;
    if (rival < 0) return;
    const theirs = cells.neighbours[p].filter((q) => cells.cells[q].owner === rival);
    const q = [...theirs].sort((a, b) => sharedOf(cells, p, b) - sharedOf(cells, p, a) || a - b)[0];
    const face = front(cells, p, theirs);
    // A river or a pass is what gets fought over. Mountains part two realms and keep the peace, so they count against.
    const fought = (face.river + face.pass - 0.5 * face.ridge) / face.shared;
    ranked.push({ p, rival, q, face, rank: 0.6 * fought + 0.4 * roll(input, ST.take, p) });
  });
  ranked.sort((a, b) => b.rank - a.rank || a.p - b.p);

  const wanted = Math.min(ROLES.length, Math.max(1, Math.round(contest * 6)));
  const chosen = new Set<number>();
  for (const { p, rival, q, face } of ranked) {
    if (chosen.size >= wanted) break;
    if (cells.neighbours[p].some((n) => chosen.has(n))) continue;
    const owner = cells.cells[p].owner;
    const mine = holdings[p][0].from;
    const theirs = holdings[q][holdings[q].length - 1].from;
    const { along, line } = face;
    if (ROLES[chosen.size] === "take") {
      const drawn = tick(EVENTS_FROM + (EVENTS_TO - EVENTS_FROM) * roll(input, ST.take, p, 1));
      const lost = tick(Math.max(theirs + 0.03, Math.min(mine, drawn - 0.16)));
      // Never before the winner is a realm at all.
      const at = tick(Math.max(drawn, lost + 0.1, first[owner] + 0.03));
      if (at > EVENTS_TO) continue;
      const before = holdings[p];
      holdings[p] = [
        { from: lost, realm: rival },
        { from: at, realm: owner },
      ];
      if (!inOnePiece(cells, holdings, R)) {
        holdings[p] = before;
        continue;
      }
      const event: LandEvent = { kind: "take", at, cell: p, from: rival, to: owner, along };
      events.push(event);
      const until = tick(at + LATELY);
      strips.push({ cell: p, from: tick(at - LEAD), ...(until < 1 && { until }), between: [owner, rival], line });
      forts.push({ event, line, born: at });
    } else {
      const at = tick(0.84 + 0.12 * roll(input, ST.dispute, p, 1));
      if (at < Math.max(mine, theirs) + 0.05) continue;
      const event: LandEvent = { kind: "dispute", at, cell: p, holder: owner, rival, along };
      events.push(event);
      strips.push({ cell: p, from: at, between: [owner, rival], line });
      forts.push({ event, line, born: at });
    }
    chosen.add(p);
  }

  events.sort((a, b) => a.at - b.at);
  forts.sort((a, b) => a.event.at - b.event.at);
  return {
    cells: cells.cells.map((c, k) => ({ ...c, held: holdings[k] })),
    gone,
    strips,
    events,
    forts,
  };
}
