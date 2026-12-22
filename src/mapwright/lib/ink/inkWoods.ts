/*
 * The woods (#1456): every tree of a wood as a small crown, massed, so a wood reads as clumps of trees with a
 * ragged rim and not as a stain. No tree is stamped: the fills are a few washes of many discs, and the outlines
 * one stroke, each crown's cut away where a crown in front of it (further south) covers it. From so far off that
 * a crown would be a dot, one crown stands for those of its patch of ground.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { charInk, charredAt, charTree } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { BLOSSOM_FROM } from "@/mapwright/lib/ink/moods";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import type { DrawInput, OpSink, Sheet, WashStroke } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import { TREE_KINDS } from "@/mapwright/public/town";

const WOOD_CROWN = stage("ink.wood.crown");

/** The smallest crown drawn, in units; a smaller one stands for its patch. */
export const LEAST_CROWN = 2.6;
/** Patch side, in least crowns, when crowns stand for patches: under two, so they still touch. */
const PATCH = 1.5;
/** Crowns are planted a little apart; drawn swollen they close up into a clump. */
const SWELL = 1.12;
/** The soft green under a wood reaches this far past each crown, in radii. */
const UNDERLAY = 1.7;
const POINTS = 16;
const UNIT = Array.from({ length: POINTS }, (_, i) => direction((i * 2 * Math.PI) / POINTS));
/** Radius round a quill's lobed crown, repeated four times. */
const LOBES = [0.86, 1.04, 1.12, 1.04];
/** Side of a wash tile, in units. */
const TILE = 110;
/** A crown this large on the sheet has a shaded side drawn in it. */
const SHADED = 4;

interface Crown {
  x: number;
  y: number;
  r: number;
  /** Which of the two tones, and where a lobed crown starts its lobes. */
  roll: number;
}

function crownsOf(trees: readonly number[], sheet: Sheet): Crown[] {
  const { k, seed } = sheet;
  const taken = new Set<string>();
  const out: Crown[] = [];
  const patch = (PATCH * LEAST_CROWN) / k;
  for (let i = 0; i + TREE_STRIDE <= trees.length; i += TREE_STRIDE) {
    if (TREE_KINDS[trees[i + 5]] !== "wood") continue;
    const [x, y] = [trees[i], trees[i + 1]];
    const r = trees[i + 2] * k * SWELL;
    if (!sheet.visible(x, y, 3 * trees[i + 2] + LEAST_CROWN / k)) continue;
    const roll = rand01(seed, WOOD_CROWN, quantise(x), quantise(y));
    if (r < LEAST_CROWN) {
      const cell = `${Math.floor(x / patch)},${Math.floor(y / patch)}`;
      if (taken.has(cell)) continue;
      taken.add(cell);
    }
    out.push({ x: sheet.x(x), y: sheet.y(y), r: Math.max(r, LEAST_CROWN * (0.85 + 0.45 * roll)), roll });
  }
  // Back to front: a crown further south stands in front.
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

function outline({ x, y, r, roll }: Crown, lobed: boolean): number[] {
  const turn = Math.floor(roll * POINTS);
  const out: number[] = [];
  for (let i = 0; i < POINTS; i++) {
    const [cos, sin] = UNIT[i];
    const reach = lobed ? r * LOBES[(i + turn) % LOBES.length] : r;
    out.push(x + cos * reach, y + sin * reach);
  }
  return out;
}

/** The crown as a plain polygon of half as many points, for a wash. */
function blob({ x, y, r }: Crown, grown: number, dx = 0, dy = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < POINTS; i += 2) out.push(x + dx + UNIT[i][0] * r * grown, y + dy + UNIT[i][1] * r * grown);
  return out;
}

/** Whether a point lies under a crown drawn after the one numbered `behind`. */
function cover(crowns: readonly Crown[]): (px: number, py: number, behind: number) => boolean {
  let widest = LEAST_CROWN;
  for (const crown of crowns) widest = Math.max(widest, crown.r);
  const size = 2 * widest;
  const key = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
  const cells = new Map<number, number[]>();
  crowns.forEach((crown, i) => {
    const at = key(Math.floor(crown.x / size), Math.floor(crown.y / size));
    const list = cells.get(at);
    if (list) list.push(i);
    else cells.set(at, [i]);
  });
  return (px, py, behind) => {
    const cx = Math.floor(px / size - 0.5);
    const cy = Math.floor(py / size - 0.5);
    for (let gx = cx; gx <= cx + 1; gx++) {
      for (let gy = cy; gy <= cy + 1; gy++) {
        for (const j of cells.get(key(gx, gy)) ?? []) {
          if (j <= behind) continue;
          const dx = crowns[j].x - px;
          const dy = crowns[j].y - py;
          const reach = crowns[j].r * 0.96;
          if (dx * dx + dy * dy < reach * reach) return true;
        }
      }
    }
    return false;
  };
}

/** The crowns by the patch of sheet they stand in. */
function tilesOf(crowns: readonly Crown[]): Crown[][] {
  const tiles = new Map<string, Crown[]>();
  for (const crown of crowns) {
    const at = `${Math.floor(crown.x / TILE)},${Math.floor(crown.y / TILE)}`;
    const tile = tiles.get(at);
    if (tile) tile.push(crown);
    else tiles.set(at, [crown]);
  }
  return [...tiles.values()];
}

/** Every outline as open runs, leaving out what a crown in front hides. */
function linework(crowns: readonly Crown[], lobed: boolean): number[][] {
  const hidden = cover(crowns);
  const runs: number[][] = [];
  crowns.forEach((crown, i) => {
    const ring = outline(crown, lobed);
    let run: number[] = [];
    const close = () => {
      if (run.length) runs.push(run);
      run = [];
    };
    for (let a = 0; a < POINTS; a++) {
      const b = (a + 1) % POINTS;
      const [ax, ay, bx, by] = [ring[2 * a], ring[2 * a + 1], ring[2 * b], ring[2 * b + 1]];
      if (hidden((ax + bx) / 2, (ay + by) / 2, i)) {
        close();
        continue;
      }
      if (!run.length) run.push(ax, ay);
      run.push(bx, by);
    }
    close();
    if (crown.r < SHADED) return;
    const shade: number[] = [];
    for (let a = 0; a <= POINTS / 4; a++) shade.push(crown.x + UNIT[a][0] * crown.r * 0.58, crown.y + UNIT[a][1] * crown.r * 0.58);
    if (!hidden(shade[POINTS / 4], shade[POINTS / 4 + 1], i)) runs.push(shade);
  });
  return runs;
}

/** The crowns still green: a burned wood stands as black stakes, and an abandoned town's water has taken the rest. */
function harmed(input: DrawInput, sink: OpSink, crowns: readonly Crown[]): Crown[] {
  const { sheet, hand, pen, mood } = input;
  const green: Crown[] = [];
  const soot = charInk(mood);
  for (const crown of crowns) {
    const mx = (crown.x - sheet.width / 2) / sheet.k + sheet.view.cx;
    const my = (crown.y - sheet.height / 2) / sheet.k + sheet.view.cy;
    if (input.decline === "abandoned" && wetAt(input, mx, my)) continue;
    if (!charredAt(input, mx, my)) green.push(crown);
    // Not every trunk is left standing, or a burned wood is one black mat.
    else if (crown.roll < 0.45) charTree(pen, crown.x, crown.y, crown.r * 0.9, hand.projection === "elevation" ? "standing" : "disc", Math.floor(crown.roll * 0xffff), soot);
  }
  pen.flush(sink, "ink");
  return green;
}

/** The washes go to the brush, the outlines straight to the ink, where what is drawn later may still erase them. */
export function inkWoods(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, brush, mood } = input;
  let crowns = crownsOf(town.outskirts.trees, sheet);
  if (input.harm) crowns = harmed(input, sink, crowns);
  if (!crowns.length) return;
  const lobed = hand.tree !== "disc";
  const tiles = tilesOf(crowns);
  // Each wash goes down tile by tile: a canvas takes ages over one fill of tens of thousands of rings.
  const wash = (id: string, of: (crown: Crown) => number[] | null, stroke: Pick<WashStroke, "pigment" | "strength">) =>
    tiles.forEach((tile, i) => {
      const paths = tile.map(of).filter((path) => path !== null);
      if (paths.length) brush.wash(shapeOf(paths, true), { id: `${id}:${i}`, key: 0, ...stroke });
    });
  wash("wood:under", (c) => blob(c, UNDERLAY), { pigment: "green", strength: 0.22 });
  if (hand.shadow) wash("wood:shadow", (c) => blob(c, 1, 0.32 * c.r, 0.42 * c.r), { pigment: "shadow", strength: 0.2 });
  const { season } = mood.mood;
  // Bare woods are a pale cloud of branches: no crowns laid, only their outlines, fainter.
  if (!mood.bare) {
    wash("wood:crowns", (c) => blob(c, 1), { pigment: "green", strength: 0.7 });
    wash("wood:dark", (c) => (c.roll < 0.35 ? blob(c, 0.85) : null), { pigment: "green", strength: 0.45 });
  }
  // A share of crowns turns in autumn; a few blossom in spring.
  if (season === "autumn") wash("wood:russet", (c) => (c.roll > 0.3 && c.roll < 0.72 ? blob(c, 0.97) : null), { pigment: "russet", strength: 0.62 });
  if (season === "spring") {
    wash("wood:blossom", (c) => (c.roll > BLOSSOM_FROM ? blob(c, 0.9) : null), { pigment: "blossom", strength: 0.85 });
    // Petals off the trees in bloom, on the ground round their feet.
    const specks: number[] = [];
    for (const c of crowns) {
      if (c.roll <= BLOSSOM_FROM) continue;
      for (let i = 0; i < 3; i++) {
        const [dx, dy] = UNIT[Math.floor(rand01(sheet.seed, WOOD_CROWN, quantise(c.x), quantise(c.y), 1 + i) * POINTS)];
        const out = c.r * (1.15 + 0.5 * rand01(sheet.seed, WOOD_CROWN, quantise(c.x), quantise(c.y), 9 + i));
        specks.push(c.x + dx * out, c.y + dy * out, 0.55);
      }
    }
    if (specks.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(specks), rgb: mood.pigment("blossom"), alpha: 0.8 });
  }
  const fine = Math.min(1, crowns[0].r / 5);
  sink.push("ink", {
    t: "stroke",
    shape: shapeOf(linework(crowns, lobed), false),
    rgb: mood.greenInk,
    alpha: (0.55 + 0.3 * fine) * (mood.bare ? 0.6 : 1),
    width: 0.55 + 0.4 * fine,
    cap: "round",
    join: "round",
  });
}
