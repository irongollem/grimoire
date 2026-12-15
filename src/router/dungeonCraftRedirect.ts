import type { LocationQuery, RouteLocationRaw } from "vue-router";

// Dungeon Craft shrank to Features, Traproom and Enigmarium (#1437). The other four tabs
// moved to a page of their own, so an old `/dungeon-craft?tab=…` link lands on its new home.
// `beforeEnter` does not fire when only the query changes on the route already showing, which
// is acceptable: a bookmark or an old link is a fresh entry, and the view itself falls back
// to Features for a tab it no longer has.
type Home = { path: string; tab?: string };
const HOMES: Record<string, Home> = {
  "roll-tables": { path: "/roll-tables" },
  "loot-tables": { path: "/vault", tab: "loot-tables" },
  "notice-boards": { path: "/locations", tab: "notice-boards" },
  cartographer: { path: "/cartographer" },
};

export function dungeonCraftTabRedirect(to: { query: LocationQuery }): RouteLocationRaw | undefined {
  const tab = to.query.tab;
  const home = typeof tab === "string" ? HOMES[tab] : undefined;
  if (!home) return undefined;
  // Every other key (a Stripe return's credit_purchase, say) travels with the visitor.
  const { tab: _tab, ...rest } = to.query;
  const query = home.tab ? { ...rest, tab: home.tab } : rest;
  return Object.keys(query).length > 0 ? { path: home.path, query } : { path: home.path };
}
