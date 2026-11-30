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
      name: "scriptorium-lib-no-upper-layers",
      severity: "error",
      comment:
        "The Scriptorium module keeps its own layering (#1176): its lib, illuminator lib and Tiptap extensions sit below its composables, components and views, and below the app's composables and stores.",
      // A Tiptap extension may import the Vue component that renders its node
      // view (entityEmbed -> EntityEmbedView, coverPage -> CoverPageView,
      // tocBlock -> ContentsView) or its popup (slashMenu -> SlashMenuList), as a
      // node-view extension does; it still may not reach composables, stores or views.
      from: { path: "^src/scriptorium/(lib|illuminator/lib|tiptap)/" },
      to: {
        path: "^src/(scriptorium/(composables|components|views|illuminator/components|stores)/|composables/|stores/)",
        pathNot: "^src/scriptorium/components/(EntityEmbedView|CoverPageView|ContentsView|kit/SlashMenuList)\\.vue$",
      },
    },
    {
      name: "scriptorium-stores-no-composables",
      severity: "error",
      comment: "The Scriptorium's UI store sits below composables, as every store does.",
      from: { path: "^src/scriptorium/stores/" },
      to: { path: "^src/(scriptorium/composables/|composables/)" },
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
      name: "ai-table-slice-boundary",
      severity: "error",
      comment:
        "src/aiTable/ is a vertical slice (#1327): the rest of the app reaches it only through src/aiTable/public/, so its views, components, composables and lib can change without a hunt for importers. Test files follow the same rule (depcruise skips them; src/aiTable/README.md says so).",
      // The router is the one outsider allowed further in, and only into views/
      // (next rule): dependency-cruiser cannot except a single from/to pair.
      from: { pathNot: "^(src/aiTable/|src/router/routes\\.ts$)" },
      to: { path: "^src/aiTable/", pathNot: "^src/aiTable/public/" },
    },
    {
      name: "ai-table-slice-boundary-router",
      severity: "error",
      comment:
        "The router lazy-loads the AI table's views and nothing else of the slice (#1327); see ai-table-slice-boundary.",
      from: { path: "^src/router/routes\\.ts$" },
      to: { path: "^src/aiTable/", pathNot: "^src/aiTable/(views|public)/" },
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
