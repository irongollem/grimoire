import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { terrainCost } from "@/mapwright/lib/cost";
import { hash32, stage } from "@/mapwright/lib/hash";
import { landDetail } from "@/mapwright/lib/land/detail";
import { generateLand } from "@/mapwright/lib/land/generate";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { findPath } from "@/mapwright/lib/path";
import { compileTerrain } from "@/mapwright/lib/terrain";
import { angleOf, direction } from "@/mapwright/lib/trig";

/**
 * A recipe is stored and the map drawn again from it (#1456 decision 9), so the same recipe must give the same
 * bits on every engine and after every refactor. Tests run on one engine, so the first half can only be held by
 * reading the source.
 */
const SLICE = join(import.meta.dirname, "..");

/** What the language leaves to the engine, or what differs from one run to the next. */
const BANNED =
  /Math\.(random|sin|cos|tan|asin|acos|atan2?|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|cbrt|hypot)\b|Math\s*\[|\{[^{}]*\}\s*=\s*Math\b|\*\*|\bDate\b|\bperformance\.|\blocaleCompare\b|\bIntl\b|\bcrypto\b/g;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return sources(full);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [full] : [];
  });
}

/** Comments may name the banned functions; only code is read. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

/** FNV-1a over the exact bytes of the numbers, so one bit of difference shows. */
function fold(values: Iterable<number>): number {
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h = 0x811c9dc5;
  for (const byte of bytes) h = Math.imul(h ^ byte, 0x01000193);
  return h >>> 0;
}

/** Every number and every character of a value, in order: a name or an id is held as well as a coordinate. */
function flat(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (typeof value === "boolean") out.push(value ? 1 : 0);
  else if (typeof value === "string") {
    out.push(value.length);
    for (let i = 0; i < value.length; i++) out.push(value.charCodeAt(i));
  } else if (ArrayBuffer.isView(value)) out.push(...Array.from(value as unknown as ArrayLike<number>));
  else if (Array.isArray(value)) for (const item of value) flat(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) flat(item, out);
  return out;
}

/** The digests of a land and of a 40 km window of it, one per part of the model. */
function landDigests(seed: number) {
  const recipe = rolledLand({ seed });
  const model = generateLand(recipe);
  const seat = model.settlements.find((s) => s.tier === 3) ?? model.settlements[0];
  const detail = landDetail(model, recipe, { cx: seat.x, cy: seat.y, width: 40_000 });
  const of = (value: unknown) => fold(flat(value));
  return {
    height: of(model.grid.height),
    biome: of(model.grid.biome),
    realm: of(model.grid.realm),
    rivers: of(model.rivers),
    lakes: of(model.lakes),
    coast: of(model.coast),
    settlements: of(model.settlements),
    roads: of(model.roads),
    borders: of(model.borders),
    realms: of(model.realms),
    passes: of(model.passes),
    ruins: of(model.ruins),
    hamlets: of(detail.hamlets),
    tracks: of(detail.tracks),
    fields: of(detail.fields),
    brooks: of(detail.brooks),
  };
}

/** Neither land has a ruin (only a pin makes one), so `ruins` is the digest of nothing in both. */
const PINNED_LAND_7 = {
  height: 392719935,
  biome: 552021640,
  realm: 296951077,
  rivers: 3120207730,
  lakes: 2595879110,
  coast: 63964784,
  settlements: 1179420550,
  roads: 233445227,
  borders: 3847999880,
  realms: 3037709345,
  passes: 2768954044,
  ruins: 2166136261,
  hamlets: 631902457,
  tracks: 244590727,
  fields: 288665920,
  brooks: 890895901,
};
const PINNED_LAND_11 = {
  height: 2698443685,
  biome: 326690101,
  realm: 1635036344,
  rivers: 2106714777,
  lakes: 1457377406,
  coast: 631272862,
  settlements: 1464429371,
  roads: 1603033537,
  borders: 2216564292,
  realms: 2989733888,
  passes: 1891169025,
  ruins: 2166136261,
  hamlets: 1089698506,
  tracks: 412765380,
  fields: 3301650401,
  brooks: 3763651557,
};

const terrain = compileTerrain({
  seed: 1456,
  profile: { top: 9, bottom: 2, relief: 40, gain: 0.5, bias: 8, waterDepth: 8, rise: 30, greenery: 0.5 },
  strokes: [
    { id: "r", kind: "river", paths: [[[-200, -90], [0, 20], [220, 60]]], radius: 18 },
    { id: "h", kind: "high", paths: [[[60, -80]]], radius: 70 },
  ],
  pins: [{ x: -100, y: 100, radius: 40 }],
});

describe("Mapwright draws the same map everywhere", () => {
  it("catches the functions it bans", () => {
    // Bug: a pattern that matches nothing, which would pass the scan below vacuously.
    const sample = "Math.cos(a) + Math.pow(a, 2) + a ** 2 + Math.random() + Date.now() + Math.sqrt(a) + Math.PI";
    expect(code(`${sample} // Math.sin`).match(BANNED)).toEqual(["Math.cos", "Math.pow", "**", "Math.random", "Date"]);
    // Bug: a way round the dotted names, or an answer that follows the machine's locale or entropy.
    const others = `Math["sin"](a); Math ['x']; const { sin, cos } = Math; a.localeCompare(b); new Intl.Collator(); crypto.getRandomValues(b); performance.now()`;
    expect(others.match(BANNED)).toEqual([
      "Math[",
      "Math [",
      "{ sin, cos } = Math",
      "localeCompare",
      "Intl",
      "crypto",
      "performance.",
    ]);
  });

  it("uses none of them", () => {
    const files = sources(SLICE);
    // Bug: a walk that reads nothing.
    expect(files.map((f) => relative(SLICE, f))).toEqual(expect.arrayContaining(["lib/terrain.ts", "public/types.ts"]));
    const found = files.flatMap((f) =>
      (code(readFileSync(f, "utf8")).match(BANNED) ?? []).map((hit) => `${relative(SLICE, f)}: ${hit}`),
    );
    expect(found).toEqual([]);
  });

  /*
   * A change in any of these numbers redraws every stored map. Change one only on purpose.
   * The height, cover and route moved once when a brushed river began to run downhill: this terrain's is drawn uphill.
   */
  it("still hashes, shapes, routes and turns as it did", () => {
    // Bug: an innocent refactor of the maths.
    const st = stage("pin.hash");
    const cells = Array.from({ length: 1000 }, (_, i) => hash32(7, st, i - 500, 3 * i, i % 5));
    const window = terrain.window({ rect: { x0: -256, y0: -256, x1: 248, y1: 248 }, lod: 3, channels: ["height", "cover"] });
    const route = findPath({
      from: [-240, 200],
      to: [240, -200],
      lod: 3,
      within: { x0: -512, y0: -512, x1: 512, y1: 512 },
      cost: terrainCost(terrain, { slope: 6, water: 12, cover: 1 }, 3),
    });
    const turns = Array.from({ length: 100 }, (_, i) => [...direction(i - 50), angleOf(i - 50, 17)]).flat();
    expect({
      hash: fold(cells),
      height: fold(window.channels.height ?? []),
      cover: fold(window.channels.cover ?? []),
      route: fold(route.points.flat()),
      turns: fold(turns),
    }).toEqual({
      hash: 3682831285,
      height: 2706380965,
      cover: 3006368678,
      route: 3302078226,
      turns: 4001141541,
    });
  });

  /*
   * A land is stored as its recipe and drawn again: these are what two seeds make, part by part, so a change shows
   * which part moved. A change in any of these redraws every stored land. Change one only on purpose.
   */
  it("still makes the lands of seeds 7 and 11 as it did", () => {
    // Bug: a change to the ground, the drainage, the people or the region's rules that moves every stored land.
    expect(landDigests(7)).toEqual(PINNED_LAND_7);
    expect(landDigests(11)).toEqual(PINNED_LAND_11);
  });
});
