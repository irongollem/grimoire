/*
 * A pin taken from a thing where it already stands leaves the town as it was (#1456, "Make this a place"): the DM taps a
 * temple, a mill or a house, makes it a place, and nothing else on the map may move. The model never reads the
 * population, so one model per seed is the whole history at every population.
 */
import { describe, expect, it } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { recipe } from "@/mapwright/lib/town/strokeKit";
import { pinHouse } from "@/mapwright/public/pinHouse";
import type { Label, TownModel, TownPinKind } from "@/mapwright/public/town";
import type { Pin } from "@/mapwright/public/types";

const SEEDS = [1456, 7, 21];

/** How many entries of `a` have no identical entry of the same id in `b`, plus those only in `b`. */
function differing<T extends { id?: string }>(a: readonly T[], b: readonly T[], key: (item: T, i: number) => string = (item, i) => item.id ?? String(i)): number {
  const held = new Map(b.map((item, i) => [key(item, i), JSON.stringify(item)]));
  const own = new Set(a.map(key));
  return a.filter((item, i) => held.get(key(item, i)) !== JSON.stringify(item)).length + b.filter((item, i) => !own.has(key(item, i))).length;
}

/** Whether two values are one, but for lengths a centimetre apart: a pin holds its landmark's place rounded to the centimetre, and the plan is turned about it again. */
function alike(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 0.0201;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => alike(x, b[i]));
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
    const [one, two] = [a as Record<string, unknown>, b as Record<string, unknown>];
    return Object.keys(one).length === Object.keys(two).length && Object.keys(one).every((k) => alike(one[k], two[k]));
  }
  return a === b;
}

/**
 * Everything that is drawn from the town. A pinned landmark differs in three ways by design and none of them moves anything
 * else: it is written under its pin (`pin`), it stands from the founding (its first stage's date, and with it the date
 * of the ward its kind makes), and it is named from its pin's id so the name holds when the seed changes.
 */
function compare(before: TownModel, after: TownModel, landmarkId?: string) {
  const strip = (model: TownModel) => model.landmarks.map((m) => ({ ...m, pin: null, stages: m.stages.map((s, i) => (i === 0 && m.id === landmarkId ? { ...s, born: 0, parts: s.parts.map((p) => ({ ...p, born: 0 })) } : s)) }));
  // A district named for the ward takes the date of that ward.
  const labels = (model: TownModel): Label[] =>
    model.labels.filter((l) => !(l.kind === "landmark" && l.ref === landmarkId)).map((l) => (l.kind === "district" ? { ...l, texts: l.texts.map((t) => ({ ...t, born: 0 })) } : l));
  return {
    buildings: differing(before.buildings, after.buildings),
    lots: differing(before.lots, after.lots),
    roads: differing(before.roads, after.roads),
    // By id: a pinned landmark is claimed first, so it is listed first, which draws nothing differently.
    landmarks: strip(before).filter((m) => !alike(m, strip(after).find((n) => n.id === m.id))).length + Math.abs(before.landmarks.length - after.landmarks.length),
    squares: differing(before.squares, after.squares),
    walls: differing(before.walls, after.walls),
    blocks: differing(before.blocks, after.blocks),
    wards: differing(before.wards.map((w) => ({ ...w, born: 0 })), after.wards.map((w) => ({ ...w, born: 0 }))),
    labels: differing(labels(before), labels(after), (l) => l.id),
    // Not the relief: a pin gives the dry footing of its kind to the ground under it (ground.ts), a few hachures a tenth of a metre.
    outskirts: JSON.stringify({ ...before.outskirts, relief: 0 }) === JSON.stringify({ ...after.outskirts, relief: 0 }) ? 0 : 1,
    notes: JSON.stringify(before.notes) === JSON.stringify(after.notes) ? 0 : 1,
  };
}

const NONE = { buildings: 0, lots: 0, roads: 0, landmarks: 0, squares: 0, walls: 0, blocks: 0, wards: 0, labels: 0, outskirts: 0, notes: 0 };

describe("a landmark pinned where it stands", () => {
  const cases = SEEDS.flatMap((seed) => {
    const base = generateTown(recipe(seed));
    return base.landmarks.map((mark) => ({ seed, base, mark }));
  });

  it.each(cases.map((c) => [`${c.mark.kind} of seed ${c.seed}`, c] as const))(
    "%s leaves the rest of the town as it was (bug: the pin's own facing, date and place in the order moved houses, streets and spurs: 319 of 7,575 footprints on a temple)",
    (_name, { seed, base, mark }) => {
      const pin: Pin<TownPinKind> = { id: "pin-a", kind: mark.kind, x: mark.at[0], y: mark.at[1], angle: mark.angle } as Pin<TownPinKind>;
      const pinned = generateTown({ ...recipe(seed), pins: [pin] });
      expect(compare(base, pinned, mark.id)).toEqual(NONE);
    },
    120_000,
  );
});

describe("a house pinned where it stands", () => {
  const cases = SEEDS.flatMap((seed) => {
    const base = generateTown(recipe(seed));
    const byCentre = [...base.buildings].sort((a, b) => ringCentroid(a.parts[0].ring)[0] - ringCentroid(b.parts[0].ring)[0]);
    const at = (n: number) => byCentre[Math.floor(byCentre.length * n)];
    return [at(0.1), at(0.5), at(0.9), byCentre.find((b) => b.use === "farm")!].map((house) => ({ seed, base, house }));
  });

  it.each(cases.map((c) => [`${c.house.use} ${c.house.id} of seed ${c.seed}`, c] as const))(
    "%s changes only that building (bug: the pin's reserve cleared its neighbours and moved a street)",
    (_name, { seed, base, house }) => {
      // Dated as it was, so the street it fronts is drawn when it was; undated (the default) it stands from the founding and
      // draws that street from then.
      const made = pinHouse(base, house.id, "pin-h")!;
      const pin = { ...made, house: { ...made.house!, born: house.born } };
      const pinned = generateTown({ ...recipe(seed), pins: [pin] });
      const own = (id: string) => id === house.id || id === "house:pin-h";
      const lot = (id: string) => id === house.lot || id === "housed:pin-h";
      const strip = (m: TownModel): TownModel => ({
        ...m,
        buildings: m.buildings.filter((b) => !own(b.id)),
        lots: m.lots.filter((l) => !lot(l.id)),
      });
      const [one, two] = [strip(base), strip(pinned)];
      expect(compare(one, two)).toEqual({ ...NONE, buildings: 0 });
      const where = pinned.buildings.find((b) => b.id === "house:pin-h");
      expect(JSON.stringify(where?.parts.map((p) => p.ring))).toBe(JSON.stringify(house.parts.map((p) => p.ring)));
    },
    120_000,
  );
});


