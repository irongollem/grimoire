/*
 * What the locality tests share (strokeLocality, drawnLocality): the layers of a town compared, and what differs
 * beyond a reach. Not part of the generator.
 */
import { TREE_KINDS, type TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export interface Thing {
  id: string;
  born: number;
  points: Point[];
}

function trees(model: TownModel, kind: (typeof TREE_KINDS)[number]): Thing[] {
  const all = model.outskirts.trees;
  const out: Thing[] = [];
  for (let i = 0; i < all.length; i += 6) {
    if (TREE_KINDS[all[i + 5]] !== kind) continue;
    const at: Point = [all[i], all[i + 1]];
    out.push({ id: `${at}`, born: kind === "orchard" ? all[i + 3] : 0, points: [at] });
  }
  return out;
}

export const LAYERS: Record<string, (model: TownModel) => Thing[]> = {
  building: (m) => m.buildings.map((b) => ({ id: b.id, born: b.born, points: b.parts.flatMap((p) => p.ring) })),
  lot: (m) => m.lots.map((l) => ({ id: l.id, born: l.born, points: l.ring })),
  road: (m) => m.roads.map((r) => ({ id: r.id, born: Math.min(...r.since[0]), points: r.points })),
  landmark: (m) =>
    m.landmarks.map((l) => ({ id: l.id, born: l.stages[0].born, points: [l.at, ...l.stages.flatMap((s) => s.parts.flatMap((p) => p.ring))] })),
  square: (m) => m.squares.map((q) => ({ id: q.id, born: q.stages[0].born, points: q.stages.flatMap((s) => s.ring) })),
  wall: (m) => m.walls.map((w) => ({ id: w.id, born: w.born, points: w.runs.flat() })),
  field: (m) => m.outskirts.fields.map((f) => ({ id: JSON.stringify(f.ring), born: f.born, points: f.ring })),
  wood: (m) => trees(m, "wood"),
  lone: (m) => trees(m, "lone"),
  orchard: (m) => trees(m, "orchard"),
};

/** What differs where `far` is true, among the things on the map at `born`, one line a layer. */
export function farChanges(plain: TownModel, painted: TownModel, far: (p: Point) => boolean, born: number): string[] {
  return Object.entries(LAYERS).flatMap(([layer, of]) => {
    const farParts = (model: TownModel) =>
      new Map(
        of(model)
          .filter((thing) => thing.born <= born)
          .map((thing) => [thing.id, thing.points.filter(far)] as const)
          .filter(([, points]) => points.length > 0),
      );
    const before = farParts(plain);
    const after = farParts(painted);
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (id) => JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id)),
    );
    return changed.length === 0 ? [] : [`${layer}: ${changed.length} changed`];
  });
}
