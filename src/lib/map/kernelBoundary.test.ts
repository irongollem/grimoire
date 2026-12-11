import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

/**
 * The grid kernel (#1327) imports only itself and `src/types/`, so the Atlas, the Cartographer slice and the battle
 * map can all stand on it without reaching one another through it. `map-kernel-pure` in `.dependency-cruiser.cjs`
 * holds runtime imports to that, but dependency-cruiser runs with `tsPreCompilationDeps: false` and never sees an
 * `import type`. This scan reads every import in the kernel, type imports and tests included.
 */
const SRC = join(import.meta.dirname, "..", "..");
const KERNEL = join(SRC, "lib", "map");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return files(full);
    return e.name.endsWith(".ts") && full !== import.meta.filename ? [full] : [];
  });
}

/** Every module a file names in an import, an export-from, a dynamic import or a mock. */
function specifiers(text: string): string[] {
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bvi\.mock\(\s*|^\s*import\s+)["']([^"']+)["']/gm;
  return [...text.matchAll(re)].map((m) => m[1]);
}

/** The specifiers in `text`, read from `file`, that leave the kernel for anything but `src/types/`. Packages pass. */
function breaches(file: string, text: string): string[] {
  return specifiers(text).filter((spec) => {
    let target: string;
    if (spec.startsWith("@/")) target = spec.slice(2);
    else if (spec.startsWith(".")) target = relative(SRC, normalize(join(dirname(file), spec)));
    else return false;
    return !target.startsWith("lib/map/") && !target.startsWith("types/");
  });
}

describe("the grid kernel imports only itself and src/types (#1327)", () => {
  it("tells a type import into the slice from one into the types", () => {
    // Bug caught: a scan that matches nothing (passing vacuously) or that refuses the kernel's own imports.
    const file = join(KERNEL, "x.ts");
    expect(breaches(file, `import type { EditorLayer } from "@/cartographer/lib/keymap";`)).toEqual(["@/cartographer/lib/keymap"]);
    expect(breaches(file, `import type { Tool } from "../../cartographer/lib/tools";`)).toEqual(["../../cartographer/lib/tools"]);
    expect(
      breaches(file, `import type { CellKey } from "../../types/dungeonMap.types.ts";\nimport { canonicalCells } from "./cellSignature";\nimport { describe } from "vitest";`),
    ).toEqual([]);
  });

  it("finds no kernel file importing past that line", () => {
    const kernel = files(KERNEL);
    // Bug caught: a walk that reads no files, which would pass the line below vacuously.
    expect(kernel.map((f) => relative(KERNEL, f))).toEqual(expect.arrayContaining(["edges.ts", "polygon.ts", "gestures/pen.ts"]));
    const found = kernel.flatMap((file) => breaches(file, readFileSync(file, "utf8")).map((spec) => `${relative(SRC, file)}: ${spec}`));
    expect(found).toEqual([]);
  });
});
