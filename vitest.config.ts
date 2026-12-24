// Vitest config, separate from vite.config.ts so the production build stays
// untouched by test-only concerns (happy-dom polyfills, test plugin order,
// service-worker plugin etc.). Aliases mirror vite.config.ts so `@/foo`
// imports resolve identically in tests.

import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import path from "node:path";
import { lockVitestRun } from "./scripts/heavy-lock.mjs";

// One heavy job at a time on this machine (scripts/heavy-lock.mjs): a raw `npx vitest run …` waits for the lock here,
// as `npm test` does. Watch mode, `vitest related`, CI and runs already inside the lock pass straight through.
await lockVitestRun();

// supabase/functions/**: edge functions are Deno, but their PURE logic modules
// (no Deno/https imports — e.g. _shared/credit-math.ts) are unit-tested here.
// infra/**: the Cloudflare Worker is plain JS with no build step and no
// staging environment — a mistake in it is a site-wide broken-asset event,
// so it is unit-tested here against fakes for the R2 binding and the origin.
// The promo pipeline (scripts/promo) is the maintainer's own video tooling, run by hand and kept in source control only: no test of
// it runs here or in CI, and nothing in the app imports it (the maintainer, 2 Dec 2026). Run its tests with `npm run promo:test`.
// `*.deep.test.ts` grows whole towns and lands (src/mapwright): minutes of work that only a change to the map makers can
// break, so neither `npm test` nor CI runs it. `npm run test:maps` sets TEST_MAPS and runs those files alone.
const DEEP = process.env.TEST_MAPS ? [] : ["**/*.deep.test.ts"];
const NOT_RUN = ["scripts/promo/**", ...DEEP];

const TEST_FILES = [
  "src/**/*.{test,spec}.ts",
  "scripts/**/*.{test,spec}.ts",
  // `.mjs` as well, for tooling that must run on bare `node` with no
  // install step — `scripts/migration-rebase` runs in CI before setup-node
  // and inside a git hook, so it cannot be TypeScript needing a loader.
  "scripts/**/*.{test,spec}.mjs",
  "supabase/functions/**/*.{test,spec}.ts",
  "infra/**/*.{test,spec}.js",
  // api/**: Vercel functions on the app's origin (see api/_rsvpRelay.ts).
  "api/**/*.{test,spec}.ts",
];

// The folders whose tests mount components or drive composables. See `projects`.
const DOM_TEST_FILES = [
  "src/components/**/*.{test,spec}.ts",
  "src/views/**/*.{test,spec}.ts",
  "src/composables/**/*.{test,spec}.ts",
  "src/scriptorium/components/**/*.{test,spec}.ts",
  "src/scriptorium/views/**/*.{test,spec}.ts",
  "src/scriptorium/composables/**/*.{test,spec}.ts",
  "src/aiTable/components/**/*.{test,spec}.ts",
  "src/aiTable/views/**/*.{test,spec}.ts",
  "src/aiTable/composables/**/*.{test,spec}.ts",
  // public/ holds composables and a component too, so a test beside them needs the DOM.
  "src/aiTable/public/**/*.{test,spec}.ts",
  "src/scriptorium/public/components/**/*.{test,spec}.ts",
  "src/scriptorium/public/composables/**/*.{test,spec}.ts",
  "src/cartographer/components/**/*.{test,spec}.ts",
  "src/cartographer/views/**/*.{test,spec}.ts",
  "src/cartographer/composables/**/*.{test,spec}.ts",
  "src/cartographer/public/components/**/*.{test,spec}.ts",
  "src/cartographer/public/composables/**/*.{test,spec}.ts",
  "src/illuminator/components/**/*.{test,spec}.ts",
  "src/illuminator/composables/**/*.{test,spec}.ts",
  "src/illuminator/views/**/*.{test,spec}.ts",
  "src/illuminator/paint/components/**/*.{test,spec}.ts",
  "src/illuminator/public/components/**/*.{test,spec}.ts",
  "src/quickCreate/public/components/**/*.{test,spec}.ts",
  "src/mapwright/components/**/*.{test,spec}.ts",
  "src/mapwright/views/**/*.{test,spec}.ts",
  "src/mapwright/composables/**/*.{test,spec}.ts",
];

export default defineConfig({
  plugins: [
    vue({
      template: {
        compilerOptions: {
          // Mirrors vite.config.ts — <model-viewer> is a native custom element.
          isCustomElement: (tag) => tag === "model-viewer",
        },
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@edge-shared": path.resolve(import.meta.dirname, "./supabase/functions/_shared"),
    },
  },
  test: {
    // Node 26 exposes an incomplete process-level localStorage unless a backing
    // file is configured. Tests use happy-dom's isolated implementation, so
    // disable Node's experimental copy in workers instead of emitting one
    // warning per pool process or sharing mutable storage between tests.
    execArgv: ["--no-experimental-webstorage"],
    // `src/lib/supabase.ts` throws at module-import time when VITE_SUPABASE_URL /
    // VITE_SUPABASE_ANON_KEY are missing — a deliberate guardrail so the app never
    // boots half-configured. Tests import it transitively all over the place (any
    // composable -> supabase client), so without values here every one of those
    // files dies at import with "Missing Supabase environment variables".
    //
    // It passes on a dev machine purely because `.env.local` happens to exist and
    // Vite loads it. CI checks out a bare tree, so it does not, and the whole
    // `application` job goes red. Placeholders keep the suite self-contained: no
    // `.env.local`, no CI secrets, no fresh-clone setup step. They are never dialled
    // — every test that touches Supabase mocks the client — and a syntactically
    // valid URL is required because createClient() parses it.
    env: {
      VITE_SUPABASE_URL: "http://localhost:54321",
      VITE_SUPABASE_ANON_KEY: "test-anon-key",
    },
    // Removes Web Animations from the test DOM — see the file for why.
    setupFiles: ["./vitest.setup.ts"],
    exclude: ["node_modules", "dist", ".vercel", ...NOT_RUN],
    // Explicit imports from "vitest" — no `globals: true` so TypeScript
    // doesn't need `"vitest/globals"` in tsconfig types.
    globals: false,
    clearMocks: true,
    // A whole land takes seconds to grow, and longer beside other work: the default 5 s fails a sound map on a busy machine.
    ...(process.env.TEST_MAPS ? { testTimeout: 120_000 } : {}),
    // Two environments, chosen by folder. A DOM is not free: happy-dom costs
    // about a third of a second to build, once per test file, and under one
    // environment for everything the suite built 877 of them for ~290 files
    // that touch the DOM (311s of worker time, 43% of the run).
    //
    // Vue-side folders, where tests mount components or run composables that
    // reach for `window`, get happy-dom. Everything else (rules, lib, cartographer,
    // edge-function logic, scripts) runs in plain Node. A logic test that does
    // need a DOM opts in on its first line with `// @vitest-environment happy-dom`
    // (or `jsdom`, as the Scriptorium layout tests do); without it the file fails
    // loudly with "document is not defined", never silently.
    //
    // `isolate: false` and `pool: 'vmThreads'` would also build fewer DOMs, but
    // the first shares module state and `vi.mock` registrations across files,
    // and the second swaps in per-file V8 contexts with known leaks and
    // cross-realm `instanceof` failures. Not building a DOM at all is the fix
    // that changes nothing else.
    projects: [
      {
        extends: true,
        test: {
          name: "dom",
          environment: "happy-dom",
          include: DOM_TEST_FILES,
        },
      },
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: TEST_FILES,
          exclude: [...DOM_TEST_FILES, ...NOT_RUN],
        },
      },
    ],
  },
});
