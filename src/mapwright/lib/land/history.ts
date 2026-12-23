/*
 * The history of a land's borders put together: the story (story.ts) laid out as the realm map at every year it
 * changes, the border lines of each of those maps with the years they stood, and the forts. Today's lines are the
 * ones the land has without a history, the same ids and points; only the year each appeared is moved.
 */
import type { Cells } from "@/mapwright/lib/land/cells";
import { fortsOf } from "@/mapwright/lib/land/forts";
import type { Held } from "@/mapwright/lib/land/holds";
import { borderChains, borderLine, type BorderChain } from "@/mapwright/lib/land/realms";
import { storyOf } from "@/mapwright/lib/land/story";
import type {
  LandBorder,
  LandGrid,
  LandHistory,
  LandPass,
  LandRealm,
  LandRealmSpan,
  LandRoad,
  LandRuin,
  LandSettlement,
} from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

/** Stands for dry land nobody holds where the borders are chained: an id no realm has (they stay under 15). */
const NOBODY = 15;

export interface HistoryInput {
  grid: LandGrid;
  seed: Seed;
  contest: number;
  cells: Cells;
  held: Held;
  realms: readonly LandRealm[];
  /** Today's lines, as `bordersOf` made them. */
  borders: readonly LandBorder[];
  settlements: readonly LandSettlement[];
  roads: readonly LandRoad[];
  riverFlow: Float32Array;
  passes: readonly LandPass[];
  ruins: readonly LandRuin[];
}

export function historyOf(input: HistoryInput): { history: LandHistory; borders: LandBorder[] } {
  const story = storyOf(input);
  const forts = fortsOf(input, story.forts);

  const moments = [...new Set([0, ...story.cells.flatMap((c) => c.held.map((h) => h.from))])].sort((a, b) => a - b);
  const owners = moments.map((at) =>
    Int8Array.from(story.cells, (c) => {
      let holder = -1;
      for (const h of c.held) if (h.from <= at) holder = h.realm;
      return holder;
    }),
  );

  const spans: LandRealmSpan[] = input.realms.map((r) => ({
    id: r.id,
    name: r.name,
    seat: r.seat,
    from: Math.min(...story.cells.flatMap((c) => c.held.filter((h) => h.realm === r.id).map((h) => h.from))),
    tone: r.id,
  }));
  if (story.gone) spans.push(story.gone);

  return {
    history: {
      cell: input.cells.cell,
      cells: story.cells,
      realms: spans,
      moments,
      owners,
      strips: story.strips,
      forts,
      events: story.events,
    },
    borders: linesOf(input, moments, owners),
  };
}

const keyOf = (chain: BorderChain): string => `${chain.lo}-${chain.hi}:${chain.line.join(",")}`;

/**
 * Today's lines first, then every line that stood before them. A line that stands through several states is one entry,
 * born in the first and ended by the state that no longer has it.
 */
function linesOf(input: HistoryInput, moments: readonly number[], owners: readonly Int8Array[]): LandBorder[] {
  const { grid, cells } = input;
  const past: LandBorder[] = [];
  const realm = new Int8Array(grid.realm.length);
  let alive = new Map<string, LandBorder>();
  const last = moments.length - 1;
  for (let k = 1; k < last; k++) {
    for (let i = 0; i < realm.length; i++) {
      const holder = cells.cell[i] < 0 ? -1 : owners[k][cells.cell[i]];
      realm[i] = grid.realm[i] < 0 ? -1 : holder < 0 ? NOBODY : holder;
    }
    const now = new Map<string, LandBorder>();
    for (const chain of borderChains(grid, realm)) {
      const key = keyOf(chain);
      const standing = alive.get(key);
      if (standing) {
        standing.until = moments[k + 1];
        now.set(key, standing);
        continue;
      }
      const { lo, hi, n } = chain;
      const line: LandBorder = {
        id: `border-${lo}-${hi}-${n}@${k}`,
        points: borderLine(grid, chain),
        born: moments[k],
        until: moments[k + 1],
        between: [lo, hi === NOBODY ? -1 : hi],
      };
      past.push(line);
      now.set(key, line);
    }
    alive = now;
  }

  // Today's lines, one for each chain in the order `bordersOf` made them.
  const carried = new Set<LandBorder>();
  const today = borderChains(grid, grid.realm).map((chain, i) => {
    const before = alive.get(keyOf(chain));
    if (before) carried.add(before);
    return { ...input.borders[i], born: before ? before.born : moments[last] };
  });
  return [...today, ...past.filter((line) => !carried.has(line))];
}
