/*
 * The DM's edits laid over what the generator placed (#1456, M2b): a settlement, a pass or a ruin removed, renamed,
 * re-tiered or moved, by generated id. `settle` is never told about edits, so the selection is the same as with
 * none; edits are applied to its result, before the roads and the realms read it.
 *
 * An id is `s-<ix>-<iy>` (settlement), `p-<ix>-<iy>` (pass), `r-<ix>-<iy>` (ruin): the lattice node it was generated
 * at. A thing that is gone is matched by id or by the same kind within one node of it (a slider move shifts a site
 * by a node, and it must not regrow beside the hole). A thing with no match is appended from the edit's snapshot, so
 * what the DM kept survives a reroll of the seed. Nothing here changes a generated thing's shape: only an edited
 * pass or ruin carries `of`, so the digests of an unedited land are what they were.
 */
import { rand01 } from "@/mapwright/lib/hash";
import { heightAt } from "@/mapwright/lib/land/grid";
import { latticeOf, nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import { nearestLand } from "@/mapwright/lib/land/pins";
import { bornOf } from "@/mapwright/lib/land/settle";
import { SITE_HASH } from "@/mapwright/lib/land/sites";
import type { LandEdit, LandGrid, LandModel, LandPass, LandRuin, LandSettlement } from "@/mapwright/public/land";
import type { Point, Seed } from "@/mapwright/public/types";

export interface LandParts {
  settlements: LandSettlement[];
  passes: LandPass[];
  ruins: LandRuin[];
}

type Kind = "settlement" | "pass" | "ruin";
const PREFIX: Record<string, Kind> = { s: "settlement", p: "pass", r: "ruin" };
const ID = /^([spr])-(-?\d+)-(-?\d+)$/;

/** The id of a pass: its lattice node, `p-<ix>-<iy>`; a pass that was moved keeps the id it was edited by. */
export function passId(grid: LandGrid, pass: Pick<LandPass, "x" | "y" | "of">): string {
  if (pass.of !== undefined) return pass.of;
  const [ix, iy] = latticeOf(grid, nodeOf(grid, pass.x, pass.y));
  return `p-${ix}-${iy}`;
}

/** The id of a ruin, `r-<ix>-<iy>`, likewise. */
export function ruinId(grid: LandGrid, ruin: Pick<LandRuin, "x" | "y" | "of">): string {
  if (ruin.of !== undefined) return ruin.of;
  const [ix, iy] = latticeOf(grid, nodeOf(grid, ruin.x, ruin.y));
  return `r-${ix}-${iy}`;
}

function parse(of: string): { kind: Kind; ix: number; iy: number } | null {
  const m = ID.exec(of);
  return m ? { kind: PREFIX[m[1]], ix: Number(m[2]), iy: Number(m[3]) } : null;
}

/** Where `of` stands when nothing says otherwise: its lattice node, in metres. */
function nodeAt(grid: LandGrid, ix: number, iy: number): Point {
  return [ix * grid.step, iy * grid.step];
}

/** A moved or appended place on water is nudged to the nearest land like a pin; with none in reach a moved one stays where it was and an appended one is left out (null). */
function onLand(grid: LandGrid, at: Point): Point | null {
  if (heightAt(grid, at[0], at[1]) > 0) return at;
  const land = nearestLand(grid, at[0], at[1]);
  return land < 0 ? null : [nodeX(grid, land), nodeY(grid, land)];
}

/** Whether two ids of one kind are the same node or neighbours (a node is one lattice step). */
function near(a: { ix: number; iy: number }, b: { ix: number; iy: number }): boolean {
  return Math.abs(a.ix - b.ix) <= 1 && Math.abs(a.iy - b.iy) <= 1;
}

export function applyEdits(grid: LandGrid, seed: Seed, parts: LandParts, edits: readonly LandEdit[]): LandParts {
  if (edits.length === 0) return parts;
  let settlements = parts.settlements;
  let passes = parts.passes;
  let ruins = parts.ruins;
  /** The settlements an edit brought to tier 3, to be held against a capital that already stands. */
  const held = new Set<LandSettlement>();

  const wanted = edits.map((edit) => ({ edit, id: parse(edit.of) })).filter((e) => e.id !== null) as {
    edit: LandEdit;
    id: { kind: Kind; ix: number; iy: number };
  }[];

  for (const { edit, id } of wanted) {
    if (edit.gone === true) {
      // The id's own thing, and any of its kind a node away; a pinned thing is the DM's own mark and stays.
      if (id.kind === "settlement") {
        settlements = settlements.filter((s) => s.pin !== undefined || !(s.id === edit.of || (parseSite(s) !== null && near(parseSite(s) as Node, id))));
      } else if (id.kind === "pass") {
        passes = passes.filter((p) => p.pin !== undefined || !near(nodeIdOf(grid, p), id));
      } else {
        ruins = ruins.filter((r) => r.pin !== undefined || !near(nodeIdOf(grid, r), id));
      }
      continue;
    }
    if (edit.name === undefined) continue;
    const to = edit.at === undefined ? null : onLand(grid, edit.at);
    if (id.kind === "settlement") {
      const found = settlements.find((s) => s.id === edit.of && s.pin === undefined);
      if (found) {
        const index = settlements.indexOf(found);
        const next: LandSettlement = { ...found, name: edit.name, tier: edit.tier ?? found.tier };
        // A drop with no land in reach leaves the place where it stood: it is never lost in the sea.
        if (to) {
          next.x = to[0];
          next.y = to[1];
        }
        settlements = settlements.map((s, k) => (k === index ? next : s));
        if (next.tier === 3 && found.tier !== 3) held.add(next);
        continue;
      }
      const at = to ?? (edit.at === undefined ? onLand(grid, nodeAt(grid, id.ix, id.iy)) : null);
      if (!at) continue;
      const tier = edit.tier ?? 0;
      const made: LandSettlement = {
        id: edit.of,
        x: at[0],
        y: at[1],
        tier,
        born: bornOf(tier, rand01(seed, SITE_HASH, id.ix, id.iy)),
        site: "plain",
        name: edit.name,
        realm: -1,
      };
      settlements = [...settlements, made];
      if (tier === 3) held.add(made);
    } else {
      const list = id.kind === "pass" ? passes : ruins;
      const idOf = id.kind === "pass" ? passId : ruinId;
      const found = (list as (LandPass | LandRuin)[]).find((m) => m.pin === undefined && idOf(grid, m) === edit.of);
      const at = edit.at ?? (found ? ([found.x, found.y] as Point) : nodeAt(grid, id.ix, id.iy));
      const mark = { x: at[0], y: at[1], name: edit.name, of: edit.of };
      const out = found ? (list as (LandPass | LandRuin)[]).map((m) => (m === found ? { ...m, ...mark } : m)) : [...list, mark];
      if (id.kind === "pass") passes = out as LandPass[];
      else ruins = out as LandRuin[];
    }
  }

  // Two capitals are one too many: a tier 3 the DM held, while another stands, is a city.
  if (held.size > 0) {
    let standing = settlements.filter((s) => s.tier === 3 && !held.has(s)).length;
    settlements = settlements.map((s) => {
      if (!held.has(s)) return s;
      if (standing === 0) {
        standing = 1;
        return s;
      }
      return { ...s, tier: 2 };
    });
  }
  return { settlements, passes, ruins };
}

interface Node {
  ix: number;
  iy: number;
}

function parseSite(s: LandSettlement): Node | null {
  const id = parse(s.id);
  return id ? { ix: id.ix, iy: id.iy } : null;
}

function nodeIdOf(grid: LandGrid, mark: { x: number; y: number; of?: string }): Node {
  const id = mark.of === undefined ? null : parse(mark.of);
  if (id) return { ix: id.ix, iy: id.iy };
  const [ix, iy] = latticeOf(grid, nodeOf(grid, mark.x, mark.y));
  return { ix, iy };
}

/** Every mark a DM can edit, and the id it is edited by: what the Places tool lists. */
export interface InventedMark {
  id: string;
  kind: Kind;
  at: Point;
  name: string;
  tier: number;
}

/** The settlements, passes and ruins the generator invented (none that a pin made), each by the id an edit names it by. */
export function inventedMarks(model: LandModel): InventedMark[] {
  const { grid } = model;
  const out: InventedMark[] = [];
  for (const s of model.settlements) {
    if (s.pin === undefined) out.push({ id: s.id, kind: "settlement", at: [s.x, s.y], name: s.name, tier: s.tier });
  }
  for (const p of model.passes) {
    if (p.pin === undefined) out.push({ id: passId(grid, p), kind: "pass", at: [p.x, p.y], name: p.name ?? "", tier: 0 });
  }
  for (const r of model.ruins) {
    if (r.pin === undefined) out.push({ id: ruinId(grid, r), kind: "ruin", at: [r.x, r.y], name: r.name ?? "", tier: 0 });
  }
  return out;
}
