import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

/**
 * A vertical slice (#1327) is any top-level folder of `src/` with a `public/` folder, found the same way as
 * `.dependency-cruiser.cjs` finds them. From outside, a slice is reached only through its `public/` (and the router,
 * through its `views/`); one slice reaches another the same way. `npm run arch:graph` holds that for source files, but
 * dependency-cruiser skips `*.test.ts`, so a test could import or `vi.mock` an internal path and break on the next move
 * inside the slice. This scan reads every file, tests included, for a path into a slice it may not take.
 */
const REPO_ROOT = join(import.meta.dirname, "..");
const ROOTS = ["src", "supabase/functions"];
/** The router may import the route views; nothing else outside a slice may reach past `public/`. */
const ROUTER = "src/router/routes.ts";
/** This file, whose sample paths below are strings, not imports. */
const SELF = "src/sliceBoundary.test.ts";

const SLICES = readdirSync(join(REPO_ROOT, "src"), { withFileTypes: true })
  .filter((e) => {
    const pub = join(REPO_ROOT, "src", e.name, "public");
    return e.isDirectory() && existsSync(pub) && statSync(pub).isDirectory();
  })
  .map((e) => e.name);

/** Every quoted module path into a slice, by the `@/` alias, a root-relative `/src/` path or a relative path, in an import, a dynamic import, a mock or a CSS `@import`. */
function pathsInto(slice: string): RegExp {
  return new RegExp(String.raw`["'\x60](?:@\/|\/src\/|(?:\.{1,2}\/)+(?:src\/)?)${slice}\/([^"'\x60]*)["'\x60]`, "g");
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : files(full);
    return [".ts", ".vue", ".mjs", ".css"].includes(extname(e.name)) ? [full] : [];
  });
}

/** The paths into `slice` that `file` names but may not, as `file: slice/path`. A file inside the slice may name any. */
function sliceBreaches(file: string, text: string, slice: string): string[] {
  if (file.startsWith(`src/${slice}/`)) return [];
  const allowed = file === ROUTER ? ["public/", "views/"] : ["public/"];
  return [...text.matchAll(pathsInto(slice))]
    .map((m) => m[1])
    .filter((path) => !allowed.some((prefix) => path.startsWith(prefix)))
    .map((path) => `${file}: ${slice}/${path}`);
}

describe("the vertical slice boundary (#1327)", () => {
  it("finds the slices by their public/ folder", () => {
    // Bug caught: a discovery that finds nothing, which would let the scan below pass vacuously.
    expect(SLICES).toEqual(expect.arrayContaining(["aiTable", "illuminator", "scriptorium"]));
  });

  it("tells a path past public/ from one through it", () => {
    // Bug caught: the scan passing everything (a regex that never matches) or refusing the public surface itself.
    expect(sliceBreaches("src/x.test.ts", `vi.mock("@/aiTable/composables/useTableSittings", () => ({}));`, "aiTable")).toEqual([
      "src/x.test.ts: aiTable/composables/useTableSittings",
    ]);
    expect(
      sliceBreaches("supabase/functions/a/b.ts", `import { x } from "../../../src/aiTable/lib/rolls.ts";`, "aiTable"),
    ).toHaveLength(1);
    expect(sliceBreaches("src/x.ts", `import { useTableUiStore } from "@/aiTable/public/table";`, "aiTable")).toEqual([]);
    expect(sliceBreaches(ROUTER, `() => import("@/scriptorium/views/ScriptoriumView.vue")`, "scriptorium")).toEqual([]);
    expect(sliceBreaches("src/x.ts", `() => import("@/scriptorium/views/ScriptoriumView.vue")`, "scriptorium")).toHaveLength(1);
    // Vite resolves a root-relative path and a stylesheet's @import too.
    expect(sliceBreaches("src/x.test.ts", `vi.mock("/src/scriptorium/lib/audience");`, "scriptorium")).toHaveLength(1);
    expect(sliceBreaches("src/assets/main.css", `@import "../scriptorium/styles/x.css";`, "scriptorium")).toHaveLength(1);
    expect(sliceBreaches("src/assets/main.css", `@import "../scriptorium/public/styles/x.css";`, "scriptorium")).toEqual([]);
    // One slice into another's internals is a breach too; into its own is not.
    expect(sliceBreaches("src/scriptorium/lib/a.ts", `import { x } from "@/aiTable/lib/rolls";`, "aiTable")).toHaveLength(1);
    expect(sliceBreaches("src/scriptorium/lib/a.ts", `import { x } from "@/scriptorium/lib/b";`, "scriptorium")).toEqual([]);
  });

  it("no file, test or not, reaches past a slice's public/ from outside it", () => {
    const all = ROOTS.flatMap((root) => files(join(REPO_ROOT, root))).map((f) => relative(REPO_ROOT, f))
      .filter((f) => f !== SELF);
    const breaches = all.flatMap((f) => {
      const text = readFileSync(join(REPO_ROOT, f), "utf8");
      return SLICES.flatMap((slice) => sliceBreaches(f, text, slice));
    });
    expect(breaches).toEqual([]);
  });
});
