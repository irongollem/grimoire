/**
 * Import-graph rules for src/. Every rule is an `error` (epic #999 story 5.1):
 * the graph was brought to zero violations, so a new cycle or layer inversion
 * fails `npm run arch:graph` rather than joining a baseline.
 *
 *   npx depcruise src --config .dependency-cruiser.cjs
 *
 * tsPreCompilationDeps is false on purpose: dependency-cruiser then works on the
 * compiled JS, where `import type` and type-only specifiers are already erased, so
 * a type-only import can neither form a cycle nor trip a layer rule. That matches
 * what the bundler sees. (.vue files are compiled through @vue/compiler-sfc.)
 */
const { readdirSync, existsSync, statSync } = require("node:fs");
const { join } = require("node:path");

/**
 * The vertical slices (#1327): every top-level folder of src/ that has a public/ folder. A folder joins by
 * growing one, so the boundary rules below never name a slice. src/sliceBoundary.test.ts finds them the same way.
 */
const SLICES = readdirSync(join(__dirname, "src"), { withFileTypes: true })
  .filter((e) => {
    const pub = join(__dirname, "src", e.name, "public");
    return e.isDirectory() && existsSync(pub) && statSync(pub).isDirectory();
  })
  .map((e) => e.name)
  .join("|");

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "A runtime import cycle makes module evaluation order fragile and blocks chunk splitting.",
      // `pathNot: "^$1$"` (a back-reference to the importing module's own path)
      // exempts a module importing itself: Vue needs that for a recursive
      // component (UsesAmountEditor renders itself). A cycle through any other
      // module is still reported.
      from: { path: "^(.+)$" },
      to: { circular: true, pathNot: "^$1$" },
    },
    {
      name: "lib-no-composables",
      severity: "error",
      comment: "src/lib is infrastructure below the Vue layer; composables depend on it, never the reverse.",
      from: { path: "^src/lib/" },
      to: { path: "^src/composables/" },
    },
    {
      name: "lib-no-stores",
      severity: "error",
      comment: "src/lib must not reach up into Pinia stores.",
      from: { path: "^src/lib/" },
      to: { path: "^src/stores/" },
    },
    {
      name: "map-kernel-pure",
      severity: "error",
      comment:
        "src/lib/map is the grid kernel (#1327): cells, edges, outlines and gestures that the Atlas, the Cartographer and the battle map all stand on. It imports only itself and src/types, so none of those features can pull the others in through it. This rule sees runtime imports only (tsPreCompilationDeps is off); src/lib/map/kernelBoundary.test.ts holds type imports to the same line.",
      from: { path: "^src/lib/map/" },
      to: { path: "^src/", pathNot: ["^src/lib/map/", "^src/types/"] },
    },
    {
      name: "scriptorium-lib-no-upper-layers",
      severity: "error",
      comment:
        "The Scriptorium module keeps its own layering (#1176): its lib and Tiptap extensions sit below its composables, components and views, and below the app's composables and stores.",
      // A Tiptap extension may import the Vue component that renders its node
      // view (entityEmbed -> EntityEmbedView, coverPage -> CoverPageView,
      // tocBlock -> ContentsView) or its popup (slashMenu -> SlashMenuList), as a
      // node-view extension does; it still may not reach composables, stores or views.
      from: { path: "^src/scriptorium/(public/)?(lib|tiptap)/" },
      to: {
        path: "^src/(scriptorium/(public/)?(composables|components|views|stores)/|composables/|stores/)",
        pathNot: "^src/scriptorium/components/(EntityEmbedView|CoverPageView|ContentsView|kit/SlashMenuList)\\.vue$",
      },
    },
    {
      name: "illuminator-lib-no-upper-layers",
      severity: "error",
      comment:
        "The Illuminator slice keeps its own layering (#1435): its lib (and the public/ lib), the paint engine and the recipe's pure modules sit below its composables, components and views, and below the app's composables and stores.",
      from: { path: "^src/illuminator/(public/)?lib/|^src/illuminator/paint/(engine|brushes|render|session|import|assets)/" },
      to: {
        path: "^src/(illuminator/(public/)?(composables|components|views)/|illuminator/paint/components/|illuminator/use[A-Z][A-Za-z]*\\.ts$|composables/|stores/)",
      },
    },
    {
      name: "scriptorium-stores-no-composables",
      severity: "error",
      comment: "The Scriptorium's UI store sits below composables, as every store does.",
      from: { path: "^src/scriptorium/stores/" },
      to: { path: "^src/(scriptorium/(public/)?composables/|composables/)" },
    },
    {
      name: "stores-no-composables",
      severity: "error",
      comment: "Stores sit below composables; a store importing one inverts the layering.",
      from: { path: "^src/stores/" },
      to: { path: "^src/composables/" },
    },
    {
      name: "common-no-domain-components",
      severity: "error",
      comment:
        "components/common is the shared UI layer; it may read domain data through composables, but a domain component belongs to its domain (#999 5.2.3).",
      // brand/ (BannerLoader, BrandIcon) and layout/ are shared chrome, not a
      // domain. The one domain edge is deliberate: a stat block's spell list
      // opens that spell's own sheet, and the sheet belongs to spells/.
      from: {
        path: "^src/components/common/",
        pathNot: "^src/components/common/statblock/SpellcastingList\\.vue$",
      },
      to: {
        path: "^src/components/",
        pathNot: "^src/components/(common|brand|layout)/",
      },
    },
    {
      name: "slice-lib-no-upper-layers",
      severity: "error",
      comment:
        "Inside a slice (#1327), lib/ (and public/lib/) is pure logic below the slice's composables, components, views and store, and below the app's composables and stores, as src/lib is.",
      from: { path: `^src/(${SLICES})/(public/)?lib/` },
      to: { path: ["^src/$1/(public/)?(composables|components|views|stores)/", "^src/(composables|stores)/"] },
    },
    {
      name: "slice-stores-no-composables",
      severity: "error",
      comment: "A slice's UI store sits below composables, as every store does (#1327).",
      from: { path: `^src/(${SLICES})/stores/` },
      to: { path: ["^src/$1/(public/)?composables/", "^src/composables/"] },
    },
    {
      name: "slice-boundary",
      severity: "error",
      comment:
        "A vertical slice (#1327, any src/<slice>/ with a public/ folder) is reached from outside only through its public/, so its views, components, composables and lib can change without a hunt for importers. Test files follow the same rule (depcruise skips them; src/sliceBoundary.test.ts holds them).",
      // The router is the one outsider allowed further in, and only into views/
      // (next rule): dependency-cruiser cannot except a single from/to pair.
      from: { pathNot: `^(src/(${SLICES})/|src/router/routes\\.ts$)` },
      to: { path: `^src/(${SLICES})/`, pathNot: `^src/(${SLICES})/public/` },
    },
    {
      name: "slice-boundary-between-slices",
      severity: "error",
      comment: "One slice reads another only through that slice's public/ (#1327); see slice-boundary.",
      from: { path: `^src/(${SLICES})/` },
      to: { path: `^src/(${SLICES})/`, pathNot: ["^src/$1/", `^src/(${SLICES})/public/`] },
    },
    {
      name: "slice-boundary-router",
      severity: "error",
      comment: "The router lazy-loads a slice's views and nothing else of it (#1327); see slice-boundary.",
      from: { path: "^src/router/routes\\.ts$" },
      to: { path: `^src/(${SLICES})/`, pathNot: `^src/(${SLICES})/(views|public)/` },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: "node_modules|^dist|\\.(test|spec)\\.ts$|\\.generated\\.ts$",
    },
    tsConfig: { fileName: "tsconfig.app.json" },
    tsPreCompilationDeps: false,
    moduleSystems: ["es6", "cjs"],
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".vue", ".js", ".mjs", ".json"],
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types"],
    },
    skipAnalysisNotInRules: false,
  },
};
