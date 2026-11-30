import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join, relative } from "node:path";

/**
 * The AI table slice (#1327) is reached from outside only through `src/aiTable/public/` (and the router, through
 * `views/`). `npm run arch:graph` holds that for source files, but dependency-cruiser skips `*.test.ts`, so a test
 * outside the slice could import or `vi.mock` an internal path and break on the next move inside the slice. This scan
 * reads every file outside the slice, tests included, for a path into it.
 */
const REPO_ROOT = join(import.meta.dirname, "..", "..");
const ROOTS = ["src", "supabase/functions"];
const SLICE = "src/aiTable/";
/** The router may import the route views; nothing else outside may reach past `public/`. */
const ROUTER = "src/router/routes.ts";

/** Every quoted module path into the slice, by the `@/` alias or a relative path, in an import, a dynamic import or a mock. */
const INTO_SLICE = /["'`](?:@\/|(?:\.{1,2}\/)+(?:src\/)?)aiTable\/([^"'`]*)["'`]/g;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : files(full);
    return [".ts", ".vue", ".mjs"].includes(extname(e.name)) ? [full] : [];
  });
}

/** The paths into the slice a file names that it may not, as `file: path`. */
function sliceBreaches(file: string, text: string): string[] {
  const allowed = file === ROUTER ? ["public/", "views/"] : ["public/"];
  return [...text.matchAll(INTO_SLICE)]
    .map((m) => m[1])
    .filter((path) => !allowed.some((prefix) => path.startsWith(prefix)))
    .map((path) => `${file}: aiTable/${path}`);
}

describe("the AI table slice boundary (#1327)", () => {
  it("tells a path past public/ from one through it", () => {
    // Bug caught: the scan passing everything (a regex that never matches) or refusing the public surface itself.
    expect(sliceBreaches("src/x.test.ts", `vi.mock("@/aiTable/composables/useTableSittings", () => ({}));`)).toEqual([
      "src/x.test.ts: aiTable/composables/useTableSittings",
    ]);
    expect(sliceBreaches("supabase/functions/a/b.ts", `import { x } from "../../../src/aiTable/lib/rolls.ts";`)).toHaveLength(1);
    expect(sliceBreaches("src/x.ts", `import { useTableUiStore } from "@/aiTable/public/table";`)).toEqual([]);
    expect(sliceBreaches(ROUTER, `() => import("@/aiTable/views/TableView.vue")`)).toEqual([]);
    expect(sliceBreaches("src/x.ts", `() => import("@/aiTable/views/TableView.vue")`)).toHaveLength(1);
  });

  it("no file outside the slice, test or not, reaches past public/", () => {
    const breaches = ROOTS.flatMap((root) =>
      files(join(REPO_ROOT, root))
        .map((f) => relative(REPO_ROOT, f))
        .filter((f) => !f.startsWith(SLICE))
        .flatMap((f) => sliceBreaches(f, readFileSync(join(REPO_ROOT, f), "utf8"))),
    );
    expect(breaches).toEqual([]);
  });
});
