import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { terrainCost } from "@/mapwright/lib/cost";
import { hash32, stage } from "@/mapwright/lib/hash";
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
// (`crypto.subtle.digest` is let through: it answers the same bytes the same way everywhere.)
const BANNED =
  /Math\.(random|sin|cos|tan|asin|acos|atan2?|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|cbrt|hypot)\b|Math\s*\[|\{[^{}]*\}\s*=\s*Math\b|\*\*|\bDate\b|\bperformance\.|\blocaleCompare\b|\bIntl\b|\bcrypto\b(?!\.subtle\.digest\()/g;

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
});
