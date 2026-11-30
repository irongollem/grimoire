import { defineConfig, loadEnv, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { visualizer } from "rollup-plugin-visualizer";
import path from "node:path";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { build as esbuildBuild } from "esbuild";

/**
 * Hand-rolled service worker builder.
 *
 * After `closeBundle` (when Vite has finished writing `dist/`), derives the
 * precache manifest, hashes the concatenated filename+size list to get a
 * cache-busting name, and substitutes both into `scripts/sw-template.js`
 * before writing the final `dist/sw.js`. The template itself never ships —
 * it's read off disk at build time only.
 *
 * PRECACHE THE SHELL, NOT THE BUILD. This used to walk all of `dist/` and
 * precache every file under 3 MB, which meant a first visit downloaded
 * **36.4 MB** before the app was usable: 26.1 MB of art (150 files — every
 * sheet plate, every Cardforge deck back, every Scriptorium watercolour) and
 * 9.8 MB across 449 JS chunks. Someone who never printed a sheet or opened
 * Cardforge paid for all of it.
 *
 * The JS half was the worse bug, because it silently undid work done
 * elsewhere: `model-viewer` (0.98 MB), `documents` (0.97 MB) and `pdf`
 * (0.57 MB) are lazy routes, and `useCharacterSheetPdf` goes out of its way
 * to import jspdf + html2canvas only "once a user actually exports a sheet".
 * Precaching every emitted chunk fetched them on install anyway, so the code
 * splitting bought nothing. A route-level lazy import is worthless if the
 * service worker downloads the chunk before anyone asks for it.
 *
 * So the precache is now exactly the boot shell — what `index.html` itself
 * references — and everything else is cached at runtime on first real use
 * (see `scripts/sw-template.js`). That is ~2.3 MB rather than 36.4 MB. The
 * cost is honest and bounded: offline, a route the user has never visited is
 * unavailable until they open it once online. Booting offline still works.
 *
 * Replaces vite-plugin-pwa, which was the only blocker keeping us on
 * vite@^7 (its peer dep range caps there and the package has been stale
 * for 5 months with no vite 8 support).
 */
function swPlugin(assetCdnOrigin: string): Plugin {
  /**
   * Ceiling for the whole precache. Not a tuning knob — a tripwire. The old
   * policy decayed silently because nothing failed as the number grew; a
   * budget that breaks the build is the only kind that survives. Raise it
   * deliberately, with a reason, or move the asset out of the boot path.
   */
  const SHELL_BUDGET_BYTES = 4 * 1024 * 1024;

  /**
   * The shell is what `index.html` asks the browser for in order to boot:
   * the entry script, its static modulepreloads, the stylesheets, the
   * favicons and the manifest.
   *
   * Selected by `rel`, deliberately, rather than by size. `apple-touch-icon`
   * is the reason: it is referenced from `index.html` like everything else
   * here and is 2.56 MB (1024x1024, where iOS asks for 180x180 — see #864),
   * so a size filter would drop it for the right outcome and the wrong
   * reason, and would silently re-admit it the day someone resized it. It is
   * home-screen art the OS fetches when a user installs the app; it has no
   * part in booting, so it is excluded by role and cached at runtime if it is
   * ever actually requested.
   */
  const SHELL_LINK_RELS = new Set(["modulepreload", "preload", "stylesheet", "icon", "manifest"]);

  function shellFromIndexHtml(html: string): string[] {
    // index.html is not referenced by itself, but it is the navigation
    // fallback the fetch handler serves offline, so it is always in.
    const refs = new Set<string>(["/index.html"]);

    for (const [, src] of html.matchAll(/<script\b[^>]*\bsrc="(\/[^"]+)"/gi)) {
      refs.add(src);
    }
    for (const [, tag] of html.matchAll(/<link\b([^>]*)>/gi)) {
      const rel = tag.match(/\brel="([^"]+)"/i)?.[1]?.toLowerCase().trim();
      const href = tag.match(/\bhref="(\/[^"]+)"/i)?.[1];
      if (!rel || !href) continue;
      // `rel` may carry multiple space-separated tokens ("icon shortcut").
      if (rel.split(/\s+/).some((token) => SHELL_LINK_RELS.has(token))) refs.add(href);
    }
    return [...refs].sort();
  }

  /**
   * Everything copied verbatim out of `public/`, as served paths.
   *
   * The service worker needs this to tell an immutable asset from a mutable
   * one, and the filename cannot answer that question. Vite's content hash
   * looks like `-DXiZtau7.webp`, but `public/assets/cardforge/loot-backs/
   * dragons-watch-tc.webp` matches any `-[8 chars].ext` rule too, as do
   * `alchemists-wheel-tc.webp` and `scriptorium/corder-ornament.webp`. The
   * build already knows the answer exactly, so it passes it down instead of
   * making the worker guess.
   *
   * This also fixes a latent bug in the worker's copy-forward path, which
   * treated every `/assets/` URL as content-hashed: a changed public file
   * that kept its name was copied forward from the previous deploy's cache
   * forever.
   */
  function walkPublic(root: string, prefix = ""): string[] {
    const result: string[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const full = path.join(root, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) result.push(...walkPublic(full, rel));
      else result.push("/" + rel);
    }
    return result;
  }

  // The build's real output directory, so a build with --outDir (the #999
  // profiling builds use dist-bundle/) gets its worker beside its own
  // index.html instead of failing on a dist/ that is not there.
  let distDir = path.resolve(import.meta.dirname, "dist");

  return {
    name: "grimoire-sw",
    apply: "build",
    configResolved(config) {
      distDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      // Rolldown runs closeBundle after a failed build too, when nothing was
      // written. Reading a missing index.html here then reported ENOENT in
      // place of the error that actually stopped the build.
      if (!existsSync(path.join(distDir, "index.html"))) return;
      const template = readFileSync(
        path.resolve(import.meta.dirname, "scripts/sw-template.js"),
        "utf8",
      );

      const html = readFileSync(path.join(distDir, "index.html"), "utf8");
      const files = shellFromIndexHtml(html).filter((f) =>
        existsSync(path.join(distDir, f.slice(1))),
      );
      const mutable = walkPublic(path.resolve(import.meta.dirname, "public")).sort();

      // replaceAll — the template's doc comment mentions the placeholder
      // tokens before the code uses them, so first-occurrence replace would
      // rewrite the comment and leave the real const declarations untouched.
      const body = template
        .replaceAll("__PRECACHE__",         JSON.stringify(files))
        .replaceAll("__MUTABLE__",          JSON.stringify(mutable))
        // "" when no CDN is configured — the template's own doc comment says
        // the runtime rule built on this token must be inert in that case.
        .replaceAll("__ASSET_CDN_ORIGIN__", JSON.stringify(assetCdnOrigin));

      // The cache name is a hash of the shell's filenames and sizes AND of the
      // worker's own text, so a deploy that changes either gets a cache of its
      // own. Runtime-cached assets are content-hashed (immutable) or revalidated
      // in the background, so neither needs to participate in this.
      //
      // The worker text is not optional. A sw.js that differs only in its code,
      // the public/ list or the CDN origin is still a new worker to the browser,
      // and with a shell-only hash it installed into the very cache the live
      // worker serves from; a failed critical fetch then ran the install's
      // `caches.delete(CACHE_NAME)` on that live cache, leaving every
      // navigation without a shell. Copy-forward keeps the extra installs cheap.
      const hasher = createHash("sha256");
      let shellBytes = 0;
      for (const f of files) {
        const size = statSync(path.join(distDir, f.slice(1))).size;
        shellBytes += size;
        hasher.update(f);
        hasher.update(String(size));
      }
      hasher.update(body);
      const cacheName = "grimoire-" + hasher.digest("hex").slice(0, 8);

      if (shellBytes > SHELL_BUDGET_BYTES) {
        const mb = (n: number) => (n / 1024 / 1024).toFixed(1) + " MB";
        throw new Error(
          `service-worker shell is ${mb(shellBytes)}, over the ${mb(SHELL_BUDGET_BYTES)} budget. ` +
            `Every first visit pays this before the app is usable. Move the asset out of index.html's ` +
            `boot path so it is cached on demand, or raise SHELL_BUDGET_BYTES in vite.config.ts with a reason.`,
        );
      }

      const sw = body.replaceAll("__CACHE_NAME__", cacheName);
      writeFileSync(path.join(distDir, "sw.js"), sw);

      this.info?.(
        `SW built: ${files.length} precached (${(shellBytes / 1024 / 1024).toFixed(1)} MB shell), ` +
          `${mutable.length} mutable, cache=${cacheName}`,
      );
    },
  };
}

/**
 * Strips published art out of `dist/` once it is CDN-backed (#864 / #877).
 *
 * `dist/` accrues ~22 MB of static art — cardforge loot backs, Scriptorium
 * watercolour, placeholders, sheet plates — that never changes between
 * deployments, yet is versioned and retained by every one of them. Once
 * `art:publish` has put a path's bytes in R2 and `artUrl()` resolves it to a
 * CDN URL, the copy inside `dist/` is dead weight: nothing serves it and
 * nothing links to it any more.
 *
 * ORDERING IS LOAD-BEARING: this plugin MUST run its `closeBundle` before
 * `swPlugin`'s (see the `plugins:` array below — position is the whole
 * enforcement mechanism, there is no other coupling between the two).
 * `swPlugin` walks whatever is left in `dist/`/`public/` to build the
 * precache and mutable-asset lists; running this first means the removed art
 * simply isn't there to be found, for free. Reorder these two and nothing
 * fails — the build stays green and `dist/` silently goes back to shipping
 * the full 22 MB, precached, on every deploy. That is the bug this whole
 * story exists to kill, so do not move this plugin after `swPlugin()` in the
 * array without moving this comment's warning with it.
 *
 * Driven by the manifest rather than a hand-maintained directory list: every
 * path `artManifest.json` names is guaranteed servable from the CDN once the
 * base is set (that is what `artUrl()` resolves it to), so stripping exactly
 * that set can never remove something nothing else can now reach. A
 * hardcoded list of art directories would silently drift the moment a new
 * art set landed in the manifest without a matching entry here.
 *
 * Unset CDN base → no-op, so a local `npm run build` is byte-identical to
 * before this story landed. Missing manifest → also a no-op (nothing to
 * strip yet), the same "safe to land before R2 has a single byte" property
 * `artUrl()` itself relies on.
 *
 * INVARIANT this plugin depends on: every path `artManifest.json` names must
 * reach the bundle exclusively through `artUrl()` (src/lib/assets/artUrl.ts)
 * — never as a literal `/assets/...` string built by hand. A call site that
 * writes the literal path directly still works locally (no CDN base, so
 * `artUrl()` would return it unchanged too) and then 404s on the next
 * production deploy, because this plugin deletes that exact served path from
 * `dist/` once a CDN base is configured — production, always. Four icon
 * components, a puzzle data file and five more call sites shipped precisely
 * that bug (#877) before anything caught it. Enforced by
 * `src/lib/assets/artUrl.literalPaths.test.ts`, which scans the source tree
 * for a manifest key appearing as a bare string literal outside an
 * `artUrl(` call. A path that a stylesheet must reference via a literal
 * `url()` (CSS cannot call a function) is the one legitimate exception, and
 * it is handled by excluding that key from the manifest entirely — see
 * `MANIFEST_EXCLUSIONS` in `scripts/art-manifest.ts` — never by working
 * around this plugin or the test.
 */
function artStripPlugin(assetCdnBase: string | null): Plugin {
  /**
   * manifest key → dist-relative emitted path, for art the bundler itself
   * hashed (sheet plates, via `IllustratedSheet.vue`'s `import.meta.glob`)
   * rather than copied verbatim from `public/`.
   *
   * Those never sit at their manifest key's literal path in `dist/` — Vite
   * flattens and re-hashes them (`src/assets/sheets/a4/back-adventure.webp`
   * → `assets/back-adventure-D6gzbfqU.webp`), so the direct
   * `path.join(distDir, servedPath)` check below can never find them, and
   * skips them rather than risk deleting the wrong file — which is exactly
   * what made 8.9 MB of #864's own accounting silently survive a first draft
   * of this plugin with no error anywhere. `generateBundle` is the one hook
   * that still knows the original module id (`originalFileNames`) next to
   * the emitted name; `closeBundle`, which does the actual deleting, is
   * handed only a finished `dist/` with no such mapping — hence populating
   * this map in the earlier hook for the later one to read.
   */
  const bundledOriginals = new Map<string, string>();
  // The build's real output directory (see swPlugin).
  let distDir = path.resolve(import.meta.dirname, "dist");

  return {
    name: "grimoire-art-strip",
    apply: "build",
    configResolved(config) {
      distDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      for (const [emittedPath, item] of Object.entries(bundle)) {
        if (item.type !== "asset") continue;
        const originalFileNames = (item as { originalFileNames?: string[] }).originalFileNames ?? [];
        for (const original of originalFileNames) {
          // Reported repo-root-relative, e.g. "src/assets/sheets/a4/back-adventure.webp".
          // The manifest's own key convention drops the "src" segment —
          // `sheetPlateUrl.ts`'s `resolvePlateUrl` performs the identical
          // conversion for its `artUrl()` lookup; mirrored here rather than
          // imported so this plugin stays driven by *any* bundled asset that
          // happens to have a manifest entry, not specifically by sheets.
          if (!original.startsWith("src/")) continue;
          bundledOriginals.set(`/${original.slice(4)}`, emittedPath);
        }
      }
    },
    closeBundle() {
      if (!assetCdnBase) return;

      const manifestPath = path.resolve(import.meta.dirname, "src/generated/artManifest.json");
      if (!existsSync(manifestPath)) return;

      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, string>;

      let removed = 0;
      let bytes = 0;
      const remove = (filePath: string) => {
        bytes += statSync(filePath).size;
        rmSync(filePath);
        removed++;
      };
      for (const servedPath of Object.keys(manifest)) {
        const distPath = path.join(distDir, servedPath.replace(/^\/+/, ""));
        if (existsSync(distPath)) {
          remove(distPath);
          continue;
        }
        // Not at its literal manifest path — it may instead be a Vite-bundled
        // asset (see `bundledOriginals` above) rather than one copied
        // verbatim from `public/`.
        const emitted = bundledOriginals.get(servedPath);
        const emittedPath = emitted && path.join(distDir, emitted);
        if (emittedPath && existsSync(emittedPath)) remove(emittedPath);
      }

      this.info?.(`art-strip: removed ${removed} file(s), ${(bytes / 1024 / 1024).toFixed(1)} MB, from dist/`);
    },
  };
}

/**
 * Bundles src/lib/polyfills/install.ts to an IIFE and inlines it at the very
 * top of index.html's <head>.
 *
 * THE PLACEMENT IS THE WHOLE POINT. `TypeError: Object.hasOwn is not a
 * function` took /login down in production, and the obvious fix — importing a
 * shim first in main.ts — does not work: ES imports hoist, so it would run
 * only after every chunk main.ts imports had already been evaluated. That is
 * not a theoretical race. Tracing the real bundle in a browser shows core-js
 * calling `Object.hasOwn` 64 times at module-evaluation time during boot, so a
 * module-installed shim would already have lost. A classic, non-deferred
 * script in the head runs before all of it, unconditionally.
 *
 * Built rather than hand-written into index.html so the source stays ordinary
 * TypeScript — lintable, type-checked and unit-tested like anything else —
 * and so `structuredClone` can come from a real package instead of a
 * hand-rolled clone that silently drops Dates, Maps and cycles. An earlier
 * draft of this fix did write the script into index.html by hand, which capped
 * it at what one can safely write inline; that is exactly how a half-polyfill
 * that fixes the login screen and leaves the date picker broken gets shipped.
 *
 * `target: es2015` because the engine that needs this file is by definition
 * too old to be trusted with modern syntax: one arrow function it cannot parse
 * and the script fails before installing anything. Feature-detected internally,
 * so on a current browser it costs the bytes and two `typeof` checks.
 *
 * Runs in dev too, so a dev run boots through the same code path as production.
 */
function polyfillsPlugin(): Plugin {
  let inlined: string | null = null;

  return {
    name: "grimoire-polyfills",
    transformIndexHtml: {
      order: "pre",
      async handler() {
        if (inlined === null) {
          const result = await esbuildBuild({
            entryPoints: [path.resolve(import.meta.dirname, "src/lib/polyfills/install.ts")],
            bundle: true,
            write: false,
            format: "iife",
            target: "es2015",
            minify: true,
            platform: "browser",
          });
          inlined = result.outputFiles[0].text;
        }
        return [
          {
            tag: "script",
            attrs: { id: "es-polyfills" },
            children: inlined,
            injectTo: "head-prepend",
          },
        ];
      },
    },
  };
}

/**
 * The classic songs page, `/classic/songs.html`: the songs page for phones too old to run the app (iOS 12, the
 * maintainer's son's iPhone 6; see src/classic/songsClassic.ts). A page of its own rather than a route, because the
 * app's floor is Safari 15 and this one's is Safari 12: its script is compiled here by esbuild for `safari12`, with
 * `vue` aliased to `@vue/reactivity` (the page shares the app's player and song logic but draws without Vue), and
 * inlined into src/classic/songs.html. The Supabase URL and anon key are the build's own, as the app's are.
 * Built in dev on request too, so a dev run serves the same page.
 */
function classicSongsPlugin(): Plugin {
  let env: Record<string, string> = {};
  const root = import.meta.dirname;

  async function page(): Promise<string> {
    const url = env.VITE_SUPABASE_URL;
    const key = env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("classic songs page: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are required");
    const result = await esbuildBuild({
      entryPoints: [path.resolve(root, "src/classic/songsClassic.ts")],
      bundle: true,
      write: false,
      format: "iife",
      target: ["safari12"],
      // esbuild lists destructuring from Safari 14.1 for one rare engine bug and cannot lower it; Safari 12 runs
      // ordinary destructuring fine, which is all this bundle (and @vue/reactivity) uses.
      supported: { destructuring: true },
      minify: true,
      platform: "browser",
      alias: {
        "@": path.resolve(root, "src"),
        "@edge-shared": path.resolve(root, "supabase/functions/_shared"),
        vue: path.resolve(root, "node_modules/@vue/reactivity/dist/reactivity.esm-bundler.js"),
      },
      define: {
        __CLASSIC_SUPABASE_URL__: JSON.stringify(url),
        __CLASSIC_SUPABASE_ANON_KEY__: JSON.stringify(key),
        "process.env.NODE_ENV": JSON.stringify("production"),
      },
    });
    const script = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
    const template = readFileSync(path.resolve(root, "src/classic/songs.html"), "utf8");
    return template.replace("<!-- classic-songs-script -->", () => `<script>${script}</script>`);
  }

  return {
    name: "grimoire-classic-songs",
    configResolved(config) {
      env = config.env as Record<string, string>;
    },
    configureServer(server) {
      server.middlewares.use("/classic/songs.html", (_req, res, next) => {
        page().then((html) => {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(html);
        }, next);
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "classic/songs.html", source: await page() });
    },
  };
}

/**
 * Fails the build when the boot payload grows past its budget.
 *
 * WHAT IT MEASURES, AND WHY THAT AND NOT THE SHELL. `swPlugin` already has
 * `SHELL_BUDGET_BYTES`, and it did not catch #897: that one counts *raw* bytes
 * of the whole precache including art, so at 2.4 MB against a 4 MB ceiling it
 * had ~1.6 MB of slack — a 48 kB JS regression disappears into it without a
 * ripple. This counts only what `index.html` makes the browser fetch to start
 * (the entry script and its modulepreloads), gzipped, which is the number that
 * decides how long someone stares at a blank page on a phone.
 *
 * WHY IT EXISTS. #897 put 150 kB raw / 48 kB gzip of PDF-only code into every
 * first load because `canvg` matched no chunk-group rule and fell into the
 * `vendor` catch-all, which the entry statically imports. Nothing failed. The
 * tests passed, the build was green, and the only way to find it was to go
 * looking. A dependency added tomorrow can do exactly the same thing, and the
 * chunk-group comments below cannot stop it — they are prose, and prose does
 * not run.
 *
 * Tripping this is not automatically a defect: real features land in the boot
 * path. Raise the number deliberately, with a reason and a re-measurement, or
 * move the code out of the entry's static graph — exactly the contract
 * `SHELL_BUDGET_BYTES` states. What must not happen is the number drifting
 * upward while nobody is looking, which is the state this whole file's
 * chunking comments exist to prevent.
 *
 * The measurement prints on every build, so the trend is visible in CI logs
 * long before the ceiling is reached.
 *
 * MEASURE IT WITH `vercel build --prod`, NEVER `npm run build`. The two
 * disagree, and only one of them ships:
 *
 *     npm run build         38 files, 580.5 kB
 *     vercel build --prod   28 files, 608.6 kB  <- what ships
 *
 * Ten fewer chunks and 28 kB more. `vercel build` supplies the production env
 * (VITE_ASSET_CDN_URL and friends) and runs its own install; which of the two
 * drives the regrouping is not pinned down, and for this budget it does not
 * need to be — what matters is that the bare command understates the payload.
 * This plugin shipped calibrated to the 580.5 row, so its first ceiling landed
 * BELOW the real payload and the release job failed on every push to main
 * until it was corrected.
 *
 * SENTRY_AUTH_TOKEN is NOT the variable, though it looks like one: it flips
 * `sourcemap` to "hidden" (see `build` below) and changes nothing about the
 * boot graph — 38 files and 580.5 kB either way.
 *
 * ONE TRAP WHEN MEASURING. `vercel build` runs `npm install` itself and leaves
 * node_modules in a different state than `npm ci` does, which silently changes
 * the chunk graph. Readings taken either side of a `vercel build` are not
 * comparable, and comparing across one produced a confident, wholly wrong
 * conclusion about this very rule (see #899). Run `npm ci` before measuring,
 * and take both sides of any A/B with the same command.
 */
function bootBudgetPlugin(): Plugin {
  /**
   * 608.6 kB was the shipped payload, measured with `vercel build --prod` (see
   * the docblock above for why the other two numbers are not it), and the
   * budget sat ~6.7% above it at 650 kB: enough headroom for ordinary growth,
   * tight enough that another accidental import of a lazy subsystem breaks the
   * build rather than the first-load experience.
   *
   * #999 took the editor off the boot path (the `@floating-ui` group below)
   * and shrank and split the glyph data: `npm run perf:build` went from 640.7
   * to 447.4 kB. The shipped number has not been read yet, so this is
   * provisional: 447.4 plus the 28 kB that `vercel build --prod` has added over
   * a bare build, plus the usual headroom. Tighten it from the "boot payload"
   * line the next release job prints.
   *
   * Then story 1.4 moved the Sentry SDK behind first paint: 449.5 to 412.2 kB.
   * The same arithmetic (412.2 + 28, plus ~6.7%) gives 470.
   *
   * Then the `app-boot` group below and lazy AI panels: 413.7 to 406.0 kB,
   * measured on a build that has the app's environment (see the guard in
   * `closeBundle`). (406.0 + 28) x 1.067 = 463, so 465. A build without the
   * environment reads ~351 kB, and that number is meaningless; see the guard.
   */
  const BOOT_BUDGET_GZIP_BYTES = 465 * 1024;
  // The build's real output directory (see swPlugin). Hard-coded to dist/, a
  // build with --outDir measured whatever stale dist/ happened to be lying
  // around, or failed when there was none.
  let distDir = path.resolve(import.meta.dirname, "dist");
  let hasSupabaseEnv = false;

  return {
    name: "grimoire-boot-budget",
    apply: "build",
    configResolved(config) {
      distDir = path.resolve(config.root, config.build.outDir);
      hasSupabaseEnv = typeof config.env.VITE_SUPABASE_URL === "string" && config.env.VITE_SUPABASE_URL !== "";
    },
    // Checked at the start, not at closeBundle: a build without the env fails
    // part-way (the classic songs page needs it too) and the first message the
    // developer sees should be this one, which says what to set.
    buildStart() {
      // A build without VITE_SUPABASE_URL is a build of an app that throws on
      // its first line (src/lib/supabase.ts refuses to start without it), and
      // since every boot module shares the `app-boot` chunk, the minifier treats
      // all the code after that throw as unreachable and drops it: such a build
      // measured ~351 kB against ~406 kB for the real thing, and a budget set
      // from it would have failed the first release (#999). So it is not
      // measured at all. Placeholder values are enough; CI sets them.
      if (!hasSupabaseEnv) {
        throw new Error(
          "The boot budget cannot measure a build without VITE_SUPABASE_URL: that build throws at startup, " +
            "and the minifier drops everything after the throw, so its size means nothing. " +
            "Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (placeholders are fine), or use --mode localdb.",
        );
      }
    },
    closeBundle() {
      if (!existsSync(path.join(distDir, "index.html"))) return;
      const html = readFileSync(path.join(distDir, "index.html"), "utf8");

      // Scripts plus modulepreloads only. Stylesheets, icons and the manifest
      // are the shell's business, not the JS boot graph's, and mixing them in
      // is how the existing budget ended up too slack to mean anything.
      const refs = new Set<string>();
      for (const [, src] of html.matchAll(/<script\b[^>]*\bsrc="(\/assets\/[^"]+)"/gi)) {
        refs.add(src);
      }
      for (const [, tag] of html.matchAll(/<link\b([^>]*)>/gi)) {
        const rel = tag.match(/\brel="([^"]+)"/i)?.[1]?.toLowerCase().trim();
        const href = tag.match(/\bhref="(\/assets\/[^"]+)"/i)?.[1];
        if (rel === "modulepreload" && href) refs.add(href);
      }

      const sized = [...refs]
        .filter((ref) => existsSync(path.join(distDir, ref.slice(1))))
        .map((ref) => ({
          ref,
          gzip: gzipSync(readFileSync(path.join(distDir, ref.slice(1)))).length,
        }))
        .sort((a, b) => b.gzip - a.gzip);

      const total = sized.reduce((sum, entry) => sum + entry.gzip, 0);
      const kb = (n: number) => (n / 1024).toFixed(1) + " kB";

      this.info?.(`boot payload: ${sized.length} files, ${kb(total)} gzip (budget ${kb(BOOT_BUDGET_GZIP_BYTES)})`);

      if (total > BOOT_BUDGET_GZIP_BYTES) {
        const worst = sized
          .slice(0, 8)
          .map((entry) => `  ${kb(entry.gzip).padStart(9)}  ${entry.ref}`)
          .join("\n");
        throw new Error(
          `boot payload is ${kb(total)} gzip, over the ${kb(BOOT_BUDGET_GZIP_BYTES)} budget. ` +
            `Every first visit downloads this before the app is usable.\n\nLargest boot chunks:\n${worst}\n\n` +
            `Usually this means something lazy leaked into the entry's static graph — check whether a new ` +
            `dependency fell through to the \`vendor\` catch-all in codeSplitting.groups below, the way canvg ` +
            `did in #897. If the growth is deliberate, raise BOOT_BUDGET_GZIP_BYTES in vite.config.ts with a reason.`,
        );
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  /**
   * Source-map upload for error tracking (#644).
   *
   * Read through `loadEnv` rather than `process.env` alone so a local
   * `npm run build` picks the token up from the gitignored `.env.local` and can
   * verify the upload before anything is pushed. On Vercel — which is where the
   * production frontend actually builds, so this is the run that matters — it
   * comes from the project's environment variables instead. Unset anywhere
   * else, and then no maps are generated and no upload is attempted.
   */
  const sentryAuthToken = loadEnv(mode, import.meta.dirname, "SENTRY_").SENTRY_AUTH_TOKEN;

  /**
   * Refuse to ship a build whose Sentry configuration is present but unusable.
   *
   * On 22 Sep 2026 production shipped with `VITE_SENTRY_DSN` inlined as the
   * literal string `[SENSITIVE]`. That is what Vercel writes for a Sensitive
   * environment variable: `vercel pull` never returns the value, and since
   * this project builds in CI rather than on Vercel's own infrastructure, the
   * build receives the placeholder. The string is truthy, so `Sentry.init`
   * ran, failed to parse it, and disabled the client — browser error reporting
   * was off for an hour and nothing anywhere said so. The same trap applies to
   * the auth token, which 401s instead of uploading source maps.
   *
   * Both are build-time values, so both must be stored as Config rather than
   * Sensitive. Failing the build is the point: a release that silently stops
   * reporting errors is the one you least want to ship quietly.
   */
  for (const [name, value] of [["VITE_SENTRY_DSN", loadEnv(mode, import.meta.dirname, "VITE_").VITE_SENTRY_DSN], ["SENTRY_AUTH_TOKEN", sentryAuthToken]] as const) {
    if (value === undefined || value === "") continue;
    const broken = value.includes("[SENSITIVE]")
      || (name === "VITE_SENTRY_DSN" && !/^https?:\/\//.test(value));
    if (broken) {
      throw new Error(
        `${name} is set but unusable (${JSON.stringify(value.slice(0, 24))}). ` +
        "In Vercel this means the variable is marked Sensitive: a CI build cannot read those and gets " +
        "\"[SENSITIVE]\" instead. Store it as Config. Refusing to build rather than ship a release that " +
        "reports no errors.",
      );
    }
  }

  // Sentry pairs an event with the right source maps by debug id, so this is
  // the release's name, and what lets "resolved in the next release" ignore a
  // tab still running an older build (DUNGEON-GRIMOIRE-18). Production is built
  // in Actions (`vercel build`), where Vercel's own variable is absent or empty
  // and GITHUB_SHA is the commit. Empty on a laptop.
  const release = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "";

  // Root .env.local intentionally contains hosted credentials and Vite loads
  // it after .env.<mode>. Isolate localdb mode in its own env directory so
  // hosted values cannot silently win on precedence.
  const envDir = mode === "localdb" ? path.resolve(import.meta.dirname, "config/env/localdb") : undefined;

  /**
   * Same value `ASSET_CDN_BASE` resolves at runtime (`src/lib/storage/buckets.ts:247`),
   * restated here rather than imported: this file runs in Node, before Vite's
   * `import.meta.env` transform exists, so it cannot read a module gated on
   * that. `buckets.ts` stays the single source of truth for the *runtime*
   * value; this is only the build-time echo of the same trim/null rule,
   * resolved against the same env directory the client build itself uses.
   */
  const assetCdnBase = (() => {
    const raw = loadEnv(mode, envDir ?? import.meta.dirname).VITE_ASSET_CDN_URL?.trim();
    return raw ? raw.replace(/\/+$/, "") : null;
  })();
  // Origin only (scheme + host) — what a cross-origin `fetch` request's
  // `url.origin` will actually equal, even if the base ever carried a path.
  const assetCdnOrigin = assetCdnBase ? new URL(assetCdnBase).origin : "";

  return {
    envDir,
    define: {
      // Read by main.ts to tag the persisted query cache with the build that
      // wrote it: restored entries from another build are shown but refetched.
      // Off CI it is the constant "dev", so locally restored library content is
      // trusted for its 24 hours instead of being invalidated on every rebuild.
      __BUILD_ID__: JSON.stringify(release || "dev"),
      __SENTRY_RELEASE__: JSON.stringify(release),
      __SENTRY_ENVIRONMENT__: JSON.stringify(process.env.VERCEL_ENV ?? "development"),
      // Sentry's own tree-shaking flags. We run errors-only (no tracing, and
      // `tracesSampleRate: 0`), so the tracing code is dead weight the bundler
      // cannot prove is unreachable on its own. Debug logging likewise.
      __SENTRY_TRACING__: JSON.stringify(false),
      __SENTRY_DEBUG__: JSON.stringify(false),
      /**
       * Dev-only routes (the Paged.js spike, sheet calibration, the component
       * catalogue) also build for Vercel *preview* deployments, so a PR's preview
       * can be used to review them. Gated on VERCEL_ENV rather than on "not
       * production", so a local `npm run build` — where VERCEL_ENV is unset — still
       * strips them, and a production deploy never sees them.
       */
      __PREVIEW_BUILD__: JSON.stringify(process.env.VERCEL_ENV === "preview"),
    },
    plugins: [
      // First: it injects the pre-boot polyfill script into index.html's head.
      polyfillsPlugin(),
      classicSongsPlugin(),
      vue({
        template: {
          compilerOptions: {
            // <model-viewer> (Simulacrum 3D preview) is a native custom element,
            // not a Vue component — don't try to resolve/import it.
            isCustomElement: (tag) => tag === "model-viewer",
          },
        },
      }),
      tailwindcss(),
      // MUST come before swPlugin() — see artStripPlugin's doc comment. Both
      // hook into closeBundle, and array position is the whole ordering
      // contract between them.
      artStripPlugin(assetCdnBase),
      swPlugin(assetCdnOrigin),
      // After swPlugin: it only reads the finished dist/, and failing here
      // should not leave a half-written service worker behind.
      bootBudgetPlugin(),
      // Last: it needs the finished bundle. Skipped entirely without a token, so
      // `npm run build` stays a zero-configuration command for contributors and
      // for the CI gate in release.yml (which builds only to prove the build works
      // — a PR branch has no business minting production releases).
      ...(sentryAuthToken
        ? [
            sentryVitePlugin({
              authToken: sentryAuthToken,
              // Hardcoded rather than read from env: they are not secret, and a
              // missing env var here would fail *silently* by uploading nothing.
              org: "crocode-bv",
              project: "dungeon-grimoire",
              release: { name: release || undefined },
              // The maps are uploaded and then deleted from `dist/`, so they are
              // never served — Sentry un-minifies, the public never sees source.
              sourcemaps: { filesToDeleteAfterUpload: ["./dist/**/*.map"] },
              // Expect exactly two "could not determine a source map
              // reference" warnings, for `preload-helper` and
              // `rolldown-runtime`. Checked (6 Oct 2026, 583 chunks): those are
              // the only chunks with no `.map` sidecar, because they are
              // generated glue with no original source. There is nothing to map
              // and nothing to fix; a *third* name appearing in that list is the
              // thing worth looking at. (`_plugin-vue_export-helper` was on this
              // list until it began shipping a map of its own.)
              telemetry: false,
              // A failed upload must never fail a deploy. The worst case is one
              // release with minified stack traces; taking the whole frontend
              // down over it would be the more expensive outage by far.
              errorHandler: (err) => {
                console.warn(`::warning::Sentry source-map upload failed: ${err.message}`);
              },
            }),
          ]
        : []),
      // Bundle profiler — off unless `npm run analyze` sets ANALYZE=1, so the
      // production build and the CI gate are byte-identical with and without it.
      // Writes dist/stats.html (gitignored); `treemap` answers "what is big",
      // gzip/brotli sizes answer "what is big *over the wire*", which is the
      // number that actually decides whether a chunk needs splitting.
      // ANALYZE=json writes <outDir>/stats.json (raw-data, no browser) for the
      // scripts in scripts/perf/bundle; ANALYZE=1 keeps the interactive treemap.
      // ANALYZE_OUT names the directory when the build uses a non-default
      // --outDir, so a profiling build never has to touch dist/.
      ...(process.env.ANALYZE
        ? [
            visualizer({
              ...(process.env.ANALYZE === "json"
                ? { filename: `${process.env.ANALYZE_OUT || "dist"}/stats.json`, template: "raw-data", open: false }
                : { filename: `${process.env.ANALYZE_OUT || "dist"}/stats.html`, template: "treemap", open: true }),
              gzipSize: true,
              brotliSize: true,
            }) as Plugin,
          ]
        : []),
    ],
    server: {
      // Portless injects PORT so its proxy can reach the dev server.
      // Falls back to 5173 for plain `npm run dev`.
      port: parseInt(process.env.PORT ?? "5173"),
      strictPort: true,
    },
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
        // Canonical AI-provenance core is pure TS shared verbatim with the Deno
        // edge functions (context/compliance/provenance-architecture.md §1).
        "@edge-shared": path.resolve(import.meta.dirname, "./supabase/functions/_shared"),
      },
    },
    optimizeDeps: {
      // @jsquash/webp's Emscripten glue resolves its .wasm file relative to
      // its own `import.meta.url` at runtime; Vite's dependency optimizer
      // rewrites/copies the module in a way that breaks that lookup ("Failed
      // to construct 'URL': Invalid URL" / wasm fetch failure — a documented
      // jSquash/Vite interaction, not specific to this repo). Excluding it
      // leaves the module for Vite's normal (non-prebundled) handling, which
      // resolves the wasm correctly. It's lazy-imported (see webpEncode.ts)
      // so this has no effect on the boot bundle either way.
      exclude: ["@jsquash/webp"],
    },
    build: {
      // "hidden" emits the maps but omits the `//# sourceMappingURL` comment, so
      // the browser never fetches them and the bundle stays effectively closed
      // to a reader — Sentry resolves them by debug id instead. Paired with
      // `filesToDeleteAfterUpload`, the maps exist only between the end of the
      // build and the end of the upload.
      sourcemap: sentryAuthToken ? ("hidden" as const) : false,
      // The model-viewer feature is intrinsically about 1.03 MB minified and is
      // already isolated behind its lazy route. Keep the threshold just above
      // that known chunk so an accidentally swollen shared chunk still warns.
      chunkSizeWarningLimit: 1100,
      rolldownOptions: {
        // The release build (sourcemaps on, for Sentry) logged one
        // SOURCEMAP_BROKEN per stylesheet and Vue `<style>` block, 92 of them,
        // all from Tailwind's build transform, which returns no map unless
        // `css.devSourcemap` is on. Turning that on only moves the warning to
        // vite:css (208 lines, 13 Oct 2026), because Vite's build CSS pipeline
        // does not carry maps through either. Nothing reads a CSS map: Sentry
        // symbolicates JS, and every map is deleted after upload. Dropped by
        // plugin and code only, so the same warning from a plugin that
        // transforms JS still shows.
        onLog(level, log, handler) {
          if (log.code === "SOURCEMAP_BROKEN" && log.plugin === "@tailwindcss/vite:generate:build") return;
          handler(level, log);
        },
        // Required by `experimentalInlineCommonChunks` below. The app's only
        // entry is index.html, whose exports nothing imports.
        preserveEntrySignatures: false,
        output: {
          // `experimentalInlineCommonChunks` turns this on when it is omitted;
          // spelled out so nobody reads the default and flips it. It runs every
          // module's body through an init function in import order, which is
          // what keeps an inlined chunk's copies to one execution. Its open issue
          // is top-level await inside a static import cycle (rolldown#9548):
          // `src` has no top-level await, and dependency-cruiser fails CI on any
          // import cycle.
          strictExecutionOrder: true,
          // Vite 8 / rolldown: the function form of `manualChunks` is deprecated
          // and — importantly — is NOT consulted for virtual modules. That let
          // Vite's `__vitePreload` helper (`\0vite/preload-helper.js`, needed by
          // the entry and by every chunk with a dynamic import) get folded into
          // whichever feature chunk claimed it first. It landed in `model-viewer`,
          // so the entry statically imported 1 MB of Simulacrum-only 3D code on
          // every single page load just to reach a ~1 kB function.
          //
          // `codeSplitting.groups` is the rolldown-native replacement and does see
          // virtual modules, so the helper below is pinned to its own chunk.
          // Groups are matched in order — first match wins — so the node_modules
          // catch-all stays last.
          codeSplitting: {
            // Small common chunks are copied into the chunks that read them
            // instead of being fetched as files of their own (#999 2.14). The
            // automatic splitting cuts the app's shared code by importer set, so
            // nearly every composable and `*.types` module was its own chunk: 633
            // chunks, 275 under 2 kB, and a cold dashboard fetched 157 of them.
            // Copies avoid the union problem a merging group has (see the note
            // above `app-boot`): a chunk only ever holds code its own route
            // could reach. A runtime registry keeps one execution and one set of
            // exports per inlined chunk however many copies are loaded.
            //
            // Measured 8-9 Oct 2026 (harness, 5 runs, CPU 4x, +150 ms per API
            // request; build with the app's environment):
            //   threshold   chunks  dashboard files / gzip  /play files  boot
            //   none           633        157 / 674.7 kB       154      409.3 kB
            //   4 kB           430         89 / 702.7 kB        86      421.5 kB
            //   8 kB           336         57 / 694.1 kB        59      419.0 kB
            //   16 kB          283         33 / 691.3 kB        38      417.3 kB
            // 8 kB against none: DM cold 221 -> 120 requests, content ready
            // 675 -> 579 ms, app ready 370 -> 299 ms; DM returning visit content
            // ready 434 -> 311 ms; player cold 216 -> 121 requests, content ready
            // 472 -> 419 ms; total blocking time unchanged. 16 kB cut another
            // fifth of the requests but moved no timing beyond noise, and each
            // step up copies more code, so the threshold stops at 8 kB.
            // Every top-level route as DM and player showed the same errors
            // with and without it.
            //
            // Chunks holding styles stay files: Vite's CSS plugin emits a style
            // module's CSS from every chunk that lists it, so an inlined copy
            // would duplicate the stylesheet.
            experimentalInlineCommonChunks: {
              maxSize: 8 * 1024,
              exclude: /\.(css|scss|sass|less|styl|stylus|pcss|postcss|sss)(\?|$)/,
            },
            groups: [
              // Shared dynamic-import helper — must never ride along with a
              // feature chunk (see above).
              { name: "preload-helper", test: /vite[\\/]preload-helper/ },
              // Error tracking. Pinned to its own chunk for the same reason as
            // the preload helper above: left to the `node_modules` catch-all it
            // lands in `vendor`, and the resulting reshuffle pulled `tiptap`,
            // `dates` and `polyfills` from lazy into the entry's static graph —
            // a measured +311 kB gzip on first load for a 31 kB library.
            // Measured, not guessed: initial JS is 325 kB gzip without error
            // tracking, 357 kB with it pinned here, and 636 kB with it left in
            // `vendor`. Re-measure by summing the gzip size of every script and
            // modulepreload in `dist/index.html` before changing this line.
            { name: "sentry", test: /node_modules[\\/]@sentry/ },
            // Vue ecosystem core. Order and `@vue[\\/]` are both load-bearing:
              // the runtime ships as @vue/*, so listed after tiptap (and without
              // that alternative) it was absorbed into the editor chunk, forcing
              // every chunk that needs Vue to import all 574 kB of tiptap.
              // `@tanstack` minus the list virtualizer, which goes in `virtual` below.
              { name: "vue-core", test: /node_modules[\\/](@vue[\\/]|vue|pinia|@tanstack[\\/](?!vue-virtual|virtual-core))/ },
              // List windowing (VirtualGrid), only needed once a long list renders,
              // so kept out of `vue-core`, which the entry imports. After it, not
              // before: a group pulls in its members' dependencies, and listed
              // first this one took Vue itself along with the virtualizer.
              { name: "virtual", test: /node_modules[\\/]@tanstack[\\/](vue-virtual|virtual-core)/ },
              // 3D model viewer — Simulacrum only, keep it out of the main bundle.
              { name: "model-viewer", test: /node_modules[\\/]@google[\\/]model-viewer/ },
              // Quest graph engine — Build mode only.
              { name: "quest-flow", test: /node_modules[\\/]@vue-flow[\\/]/ },
              // Floating UI positions every reka-ui popover (AppButton's menus,
              // ConfirmDialog, the date picker), so it is boot code. It must be
              // claimed before `tiptap`: a group also captures the dependencies
              // of what it matches, and tiptap's bubble and floating menus depend
              // on it, so left to the catch-all it was filed into the editor
              // chunk. `vendor` then imported it from there, and every first
              // load downloaded the whole editor (149 kB gzip) to position a
              // tooltip (#999, measured with `npm run perf:composition`).
              { name: "vendor", test: /node_modules[\\/]@floating-ui[\\/]/ },
              // Tiptap editor — loaded on any page with a rich text field
              { name: "tiptap", test: /node_modules[\\/](@tiptap|prosemirror)/ },
              // Document, date, and compatibility packages are substantial but
              // route-specific; do not fold them into catch-all vendor.
              { name: "documents", test: /node_modules[\\/](pdf-lib|@pdf-lib|pagedjs)/ },
              // pdf.js reads an exported PDF back to check it printed as laid out
              // (#1176). It is only ever imported on export; without its own group
              // the catch-all `vendor` rule below would put it on the boot path.
              { name: "pdf-reader", test: /node_modules[\\/]pdfjs-dist/ },
              { name: "dates", test: /node_modules[\\/]date-fns/ },
              { name: "polyfills", test: /node_modules[\\/]core-js/ },
              // Babel's runtime helpers are shared across many packages. Left
              // unassigned, rolldown co-located them with their biggest consumer
              // (jspdf) inside the `pdf` chunk — and then `vendor` had to import
              // `_typeof` back out of it, making the entry statically depend on
              // all ~590 kB of PDF code. Pin them to `vendor` so the edge only
              // ever points the other way.
              { name: "vendor", test: /node_modules[\\/]@babel[\\/]runtime/ },
              // fflate is ours (tile-pack upload, archive import, Markdown export)
              // as well as a jspdf dependency. A group pulls in its members'
              // dependencies, so the `pdf` group took fflate along with jspdf,
              // and `packUpload`'s `unzipSync` made the Atlas route statically
              // import the whole `pdf` chunk (canvg, fast-png: ~200 kB gzip) on
              // every cold visit. Above `pdf` because the first match wins.
              { name: "zip", test: /node_modules[\\/]fflate/ },
              // PDF/print — only needed in Card Forge and character-sheet export.
              //
              // `canvg` is in this list for a reason that is invisible from the
              // name: it is jspdf's SVG renderer, and it (like jspdf itself)
              // depends on core-js. Matched by neither `jspdf` nor
              // `html2canvas`, it fell through to the `node_modules` catch-all
              // and landed in `vendor` — which the entry statically imports —
              // dragging 40,882 bytes of core-js into the boot graph for a
              // feature almost nobody uses on first load. `useCharacterSheetPdf`
              // defers jspdf until someone exports a sheet; that work bought
              // nothing while a sibling of jspdf sat in `vendor` holding the
              // door open. The `polyfills` group below still isolates core-js
              // into its own chunk, which is not the same thing as making it
              // lazy: a chunk is only as lazy as the chunks that import it.
              // Measured on the build that ships (`vercel build --prod`),
              // which is the only measurement that means anything here:
              // deleting `canvg` from this line takes the boot payload from
              // 608.6 kB over 28 chunks to 657.4 kB over 30, and puts
              // `polyfills` — core-js — back in the entry's static graph,
              // reachable from `vendor` and four route chunks. Adding it is
              // worth 48.8 kB gzip on every first visit.
              { name: "pdf", test: /node_modules[\\/](jspdf|html2canvas|canvg)/ },
              // Visualisation — NPC relationship web only
              { name: "viz", test: /node_modules[\\/](d3|v-network-graph)/ },
              // Supabase client
              { name: "supabase", test: /node_modules[\\/]@supabase/ },
              // UI primitives (reka-ui + vueuse + icons + tw utils)
              {
                name: "ui",
                test: /node_modules[\\/](reka-ui|@vueuse|@lucide[\\/]vue|class-variance-authority|clsx|tailwind-merge|tw-animate-css)/,
              },
              // WebP WASM fallback encoder (webpEncode.ts's lazy `import("@jsquash/webp/encode")`,
              // Safari doesn't encode WebP natively). Left unmatched it falls into the
              // `vendor` catch-all below, and `vendor` is part of the entry's static
              // graph — exactly the `canvg` trap noted above: a dynamic import only
              // stays lazy if the chunk it's grouped into isn't *also* reachable
              // eagerly. Its own chunk keeps the JS wrapper (and therefore the two
              // .wasm codecs it fetches at runtime) out of the boot payload.
              { name: "webp-fallback", test: /node_modules[\\/](@jsquash[\\/]webp|wasm-feature-detect)/ },
              // Card Forge's "Save front/back" (#1141, `useCardImageExport`'s lazy
              // import). The same trap again: unmatched, it sat in `vendor` and so
              // in every first load, for a button almost nobody presses then.
              { name: "card-image", test: /node_modules[\\/]modern-screenshot/ },
              // Everything else from node_modules
              { name: "vendor", test: /node_modules/ },
              // The app's own code that the entry reaches statically, filed apart
              // from the code that merely shares a chunk with it (#999).
              //
              // Without this group the app's code is split purely by which set of
              // importers uses a module, so a module the boot path needs and a
              // module only a lazy route needs, if they happen to share an
              // importer set, land in one chunk and the boot path downloads both.
              // `$initial` is rolldown's built-in tag for "statically imported by
              // an entry, directly or through its dependency chain": every such
              // module goes into one chunk, and everything else in `src/` is
              // left to the automatic splitting it had before. The edge only
              // points one way, since a module that is not statically reachable
              // from the entry cannot be pulled in by it.
              //
              // Measured on a build with the app's environment (gzip, boot
              // payload): 413.7 kB in 37 files before, 406.0 kB in 10 files after.
              // A build without the environment reads 351.1 kB here; that number
              // is an artefact (see bootBudgetPlugin's guard). A cold dashboard's
              // static closure (entry, DefaultLayout, DashboardView and what they
              // import) went from 181 chunks / 766 kB to 154 chunks / 703 kB.
              //
              // WHAT WAS TRIED AND REJECTED to also collapse the ~280 chunks under
              // 2 kB that the lazy routes share (do not retry without re-measuring):
              //  - A second group over the shared `src/composables|lib|types|stores`
              //    modules, whether one chunk, entries-aware with a merge threshold,
              //    one chunk per domain folder, or only modules under 2-8 kB, with
              //    and without `includeDependenciesRecursively`. Every variant cut
              //    the file count by a third, and every one made the dashboard load
              //    more: a merged chunk imports the UNION of its members'
              //    dependencies, so one tiny type module that touches the editor
              //    pulled `tiptap` (142 kB gzip) or `documents` (295 kB) into every
              //    route that used any other member. The dashboard's static
              //    closure rose from 766 kB to 976-1297 kB.
              //  - `experimentalInlineCommonChunks` was rejected here first on a
              //    boot payload of 351.1 -> 416.8 kB, measured without the app's
              //    environment. Re-measured with it, the cost is 409.3 -> 419.0 kB,
              //    and it is now on: see `experimentalInlineCommonChunks` above.
              {
                name: "app-boot",
                tags: ["$initial"],
                test: /[\\/]src[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
