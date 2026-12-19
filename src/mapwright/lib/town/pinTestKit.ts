/*
 * What the pin-in-place tests share (#1456): what differs between a town and the same town with one thing pinned.
 */

import type { Label, TownModel } from "@/mapwright/public/town";

/** How many entries of `a` have no identical entry of the same id in `b`, plus those only in `b`. */
export function differing<T extends { id?: string }>(a: readonly T[], b: readonly T[], key: (item: T, i: number) => string = (item, i) => item.id ?? String(i)): number {
  const held = new Map(b.map((item, i) => [key(item, i), JSON.stringify(item)]));
  const own = new Set(a.map(key));
  return a.filter((item, i) => held.get(key(item, i)) !== JSON.stringify(item)).length + b.filter((item, i) => !own.has(key(item, i))).length;
}

/** Whether two values are one, but for lengths a centimetre apart: a pin holds its landmark's place rounded to the centimetre, and the plan is turned about it again. */
export function alike(a: unknown, b: unknown): boolean {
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
export function compare(before: TownModel, after: TownModel, landmarkId?: string) {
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

export const NONE = { buildings: 0, lots: 0, roads: 0, landmarks: 0, squares: 0, walls: 0, blocks: 0, wards: 0, labels: 0, outskirts: 0, notes: 0 };
