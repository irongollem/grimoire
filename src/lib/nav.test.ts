import { describe, expect, it } from "vitest";
import type { GameFeature } from "@/systems/registry";
import { CAMPAIGN_SETTINGS, NAV_GROUPS, NAV_ITEMS, SESSION_TAB_ROUTES, navItemClaims, navItemHiddenByFlag, sessionTabs, withoutHostedTabs, type DmMode } from "@/lib/nav";
import { routes } from "@/router/routes";

const offersAll = () => true;
/** A system that offers nothing beyond the neutral tools, like Generic. */
const offersNone = () => false;

// Every page the sidebar held before the #1437 regroup. A page leaves only when it is removed from the app.
const PAGES = [
  "/dashboard", "/notes", "/canon", "/quests", "/calendar", "/npcs", "/locations", "/encounters", "/soundboard",
  "/table", "/party", "/factions", "/deities", "/web", "/crafting", "/downtime", "/sessions", "/campaign/settings",
  "/rules", "/monsters", "/spells", "/vault", "/codex", "/roll-tables", "/dungeon-craft", "/hall-of-heroes", "/gallery",
  "/scriptorium", "/illuminator", "/character-sheet", "/forge", "/tokens", "/minis", "/book-nook", "/cartographer",
  "/loot-tables", "/notice-boards",
];

describe("the nav", () => {
  // Bug caught: a page dropped while moving items between groups, unreachable from the sidebar.
  it("keeps every page, in a group or as Campaign settings", () => {
    const linked = [...NAV_GROUPS.flatMap((group) => group.items), CAMPAIGN_SETTINGS].map((item) => item.to);
    expect(PAGES.filter((to) => !linked.includes(to))).toEqual([]);
    expect(PAGES.filter((to) => !NAV_ITEMS.some((item) => item.to === to))).toEqual([]);
  });

  it("links each page once", () => {
    const routes = NAV_ITEMS.map((item) => item.to);
    expect(new Set(routes).size).toBe(routes.length);
  });

  // sessionTabs() drops a route it cannot find, so a renamed page would shrink
  // the session bar silently instead of failing.
  it.each(Object.keys(SESSION_TAB_ROUTES) as DmMode[])("has a nav entry for every %s session tab", (mode) => {
    expect(sessionTabs(mode, offersAll, true).map((item) => item.to)).toEqual([...SESSION_TAB_ROUTES[mode]]);
  });
});

// `singular` promises a "New x" action (#1437): without a route of its own the action is silently never offered.
describe("a page that names its record", () => {
  it("has a /new route", () => {
    const paths = new Set(routes.map((route) => route.path));
    const missing = NAV_ITEMS.filter((item) => item.singular && !paths.has(`${item.to}/new`)).map((item) => item.to);
    expect(missing).toEqual([]);
  });
});

describe("navItemHiddenByFlag", () => {
  const flagged = NAV_ITEMS.find((item) => item.featureFlag === "simulacrum");
  const plain = NAV_ITEMS.find((item) => item.featureFlag === undefined);

  it("hides a flagged page only while its flag says hidden", () => {
    expect(flagged).toBeDefined();
    expect(navItemHiddenByFlag(flagged!, true, offersAll, true)).toBe(true);
    expect(navItemHiddenByFlag(flagged!, false, offersAll, true)).toBe(false);
  });

  it("never hides a page that carries no flag", () => {
    expect(plain).toBeDefined();
    expect(navItemHiddenByFlag(plain!, true, offersAll, true)).toBe(false);
  });
});

describe("game-system gating", () => {
  const FIVE_E: Record<string, GameFeature> = {
    "/encounters": "encounters",
    "/party": "party",
    "/table": "party",
    "/rules": "reliquary",
    "/monsters": "bestiary",
    "/spells": "spellbook",
    "/vault": "item-vault",
    "/codex": "character-codex",
    "/character-sheet": "party",
  };

  // Bug caught: a 5e page added to the nav without a `feature` tag stays visible
  // in a Generic campaign, where the page it opens has nothing to show.
  it.each(Object.entries(FIVE_E))("tags %s with %s and hides it where the system lacks it", (to, feature) => {
    const item = NAV_ITEMS.find((i) => i.to === to)!;
    expect(item.feature).toBe(feature);
    expect(navItemHiddenByFlag(item, false, offersNone, true)).toBe(true);
    expect(navItemHiddenByFlag(item, false, offersAll, true)).toBe(false);
  });

  // Bug caught: gating by blanket would hide the neutral tools from Generic.
  it("never hides a neutral page, whatever the system offers", () => {
    for (const to of ["/quests", "/npcs", "/locations", "/notes", "/soundboard"]) {
      const item = NAV_ITEMS.find((i) => i.to === to)!;
      expect(navItemHiddenByFlag(item, false, offersNone, true)).toBe(false);
    }
  });

  // Bug caught: the session bar resolving tabs without the system, so it shows
  // Encounters/Items/Party while the sidebar hides them.
  it.each(Object.keys(SESSION_TAB_ROUTES) as DmMode[])("drops the %s session tabs a system lacks", (mode) => {
    const tos = sessionTabs(mode, offersNone, true).map((i) => i.to);
    for (const to of Object.keys(FIVE_E)) expect(tos).not.toContain(to);
    expect(tos).toContain("/npcs");
  });
});

describe("the AI table's entry", () => {
  const table = NAV_ITEMS.find((item) => item.to === "/table")!;

  // Bug caught: a Table entry that shows where the table is closed (AI off, or an owner without the grant, #1021)
  // opens a screen that can only say so.
  it("shows only while the table is open in the campaign", () => {
    expect(navItemHiddenByFlag(table, false, offersAll, false)).toBe(true);
    expect(navItemHiddenByFlag(table, false, offersAll, true)).toBe(false);
  });

  // Bug caught: the gate on AI swallowing every other nav gate, so the table showed in a Generic campaign.
  it("is still a party surface: hidden where the system has no party", () => {
    expect(navItemHiddenByFlag(table, false, offersNone, true)).toBe(true);
  });

  // Bug caught: the AI gate leaking onto pages that have nothing to do with AI.
  it("leaves every other page showing with AI off", () => {
    for (const item of NAV_ITEMS.filter((i) => i.to !== "/table")) {
      expect(navItemHiddenByFlag(item, false, offersAll, false)).toBe(false);
    }
  });
});

describe("tab rows (tabOf)", () => {
  const lootTables = () => NAV_ITEMS.find((item) => item.to === "/loot-tables")!;
  const offered = (offers: (feature: GameFeature) => boolean) =>
    NAV_ITEMS.filter((item) => !navItemHiddenByFlag(item, false, offers, true));

  // Bug caught: Loot tables listed beside the Vault that already shows it as a tab (a second way to one place).
  it("is no row while its host page is offered", () => {
    expect(withoutHostedTabs(offered(offersAll)).map((item) => item.to)).not.toContain("/loot-tables");
  });

  // Bug caught: Generic (no Item Vault) losing every way to Loot tables, since the Vault tab is its only other door.
  it("is a row of its own when the system offers no host", () => {
    expect(offered(offersNone).map((item) => item.to)).not.toContain("/vault");
    expect(withoutHostedTabs(offered(offersNone)).map((item) => item.to)).toContain("/loot-tables");
  });

  // Bug caught: the tab's page lighting nothing, so the Vault reads as not the place you are in.
  it("lights its host", () => {
    const vault = NAV_ITEMS.find((item) => item.to === "/vault")!;
    expect(navItemClaims(vault, "/loot-tables/abc")).toBe(true);
    expect(navItemClaims(vault, "/vault/x")).toBe(true);
    expect(navItemClaims(lootTables(), "/vault")).toBe(false);
    expect(navItemClaims(NAV_ITEMS.find((item) => item.to === "/locations")!, "/notice-boards")).toBe(true);
  });

  // Bug caught: a prefix match lighting a sibling page that merely shares letters.
  it("claims only whole path segments", () => {
    const vault = NAV_ITEMS.find((item) => item.to === "/vault")!;
    expect(navItemClaims(vault, "/vaulted")).toBe(false);
  });

  // Bug caught: a tabOf pointing at a page that is not in the nav, which would make the row hidden nowhere.
  it("names a host that is in the nav", () => {
    for (const item of NAV_ITEMS.filter((i) => i.tabOf)) expect(NAV_ITEMS.some((host) => host.to === item.tabOf)).toBe(true);
  });
});
