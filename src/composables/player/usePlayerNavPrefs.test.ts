import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useTableUiStore } from "@/aiTable/public/table";
import type { CampaignRule } from "@/types/rule.types";

const session = vi.hoisted(() => ({ isPlayer: true, memberId: null as string | null }));
const roster = vi.hoisted(() => ({
  rows: undefined as unknown,
  // Lands the party after the composable exists, as a slow network does.
  arrive: (_rows: unknown) => {},
  enabled: [] as Array<() => boolean>,
}));
const game = vi.hoisted(() => ({ generic: false }));
const rules = vi.hoisted(() => ({ rows: undefined as unknown }));

vi.mock("@/lib/supabase", () => ({ supabase: {}, getCurrentUser: () => null }));
vi.mock("@/composables/rules/useGameSystem", () => ({
  useGameSystem: () => ({ offers: () => !game.generic }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ isPlayer: session.isPlayer, linkedPartyMemberId: session.memberId }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useParty: (enabled: () => boolean) => {
    roster.enabled.push(enabled);
    const data = ref(roster.rows);
    roster.arrive = (rows) => {
      data.value = rows;
    };
    return { data };
  },
}));
vi.mock("@/composables/rules/useOptionalRules", async () => {
  const actual = await vi.importActual<typeof import("@/composables/rules/useOptionalRules")>("@/composables/rules/useOptionalRules");
  return { ...actual, useOptionalRules: () => ({ data: ref(rules.rows) }) };
});

import { loadNavOrder, usePlayerNavPrefs } from "./usePlayerNavPrefs";

beforeEach(() => localStorage.clear());

// Playing a character is kept for the tab in session storage; a test must not hand it to the next one.
afterEach(() => {
  safeSessionStorage().clear();
  session.memberId = null;
  roster.rows = undefined;
  roster.enabled = [];
});

describe("loadNavOrder", () => {
  it("is empty for a fresh user", () => {
    expect(loadNavOrder()).toEqual([]);
  });

  it("converts the legacy path order once: /play is the character, hearth goes first", () => {
    localStorage.setItem("grimoire_nav_order", JSON.stringify(["/play/spells", "/play", "/play/journal"]));
    expect(loadNavOrder()).toEqual(["hearth", "spells", "character", "journal"]);
    expect(localStorage.getItem("grimoire_nav_order")).toBeNull();
    expect(JSON.parse(localStorage.getItem("grimoire_nav_order_v2") ?? "null")).toEqual([
      "hearth", "spells", "character", "journal",
    ]);
    // Second read comes from the new key.
    expect(loadNavOrder()).toEqual(["hearth", "spells", "character", "journal"]);
  });

  it("drops unknown legacy entries", () => {
    localStorage.setItem("grimoire_nav_order", JSON.stringify(["/play/gone", "/play/atlas"]));
    expect(loadNavOrder()).toEqual(["hearth", "atlas"]);
  });

  it("ignores corrupt storage, a stored value that is not a list, and entries that are not ids", () => {
    localStorage.setItem("grimoire_nav_order_v2", "{nope");
    expect(loadNavOrder()).toEqual([]);
    localStorage.setItem("grimoire_nav_order_v2", JSON.stringify({ atlas: 1 }));
    expect(loadNavOrder()).toEqual([]);
    localStorage.setItem("grimoire_nav_order_v2", JSON.stringify(["atlas", 5, null, "hearth"]));
    expect(loadNavOrder()).toEqual(["atlas", "hearth"]);
  });
});

describe("usePlayerNavPrefs visible tabs", () => {
  const ruleRow = (rule_key: string, enabled: boolean): CampaignRule => ({
    campaign_id: "c1",
    rule_key,
    enabled,
    config: null,
    updated_at: "",
  });

  beforeEach(() => {
    setActivePinia(createPinia());
    session.isPlayer = true;
    rules.rows = undefined;
    game.generic = false;
  });

  it("hides a tab whose module the DM switched off, and keeps an on-by-default tab while the rules load", () => {
    expect(usePlayerNavPrefs().sortedNav.value.map((i) => i.id)).toContain("crafting");
    rules.rows = [ruleRow("crafting", false)];
    const ids = usePlayerNavPrefs().sortedNav.value.map((i) => i.id);
    expect(ids).not.toContain("crafting");
    expect(ids).toContain("hearth");
  });

  it("shows only the standalone tabs to an account with no campaign seat", () => {
    session.isPlayer = false;
    const items = usePlayerNavPrefs().sortedNav.value;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.standalone)).toBe(true);
  });

  it("keeps the full nav in the DM's player preview, since the preview is a seat's view", () => {
    session.isPlayer = false;
    useTableUiStore().enterTablePlay("m1");
    expect(usePlayerNavPrefs().sortedNav.value.map((i) => i.id)).toContain("hearth");
  });

  // Bug caught: the tab bar reading the default list, so a reorder changes nothing.
  it("lists the tabs in the saved order", () => {
    const prefs = usePlayerNavPrefs();
    prefs.setNavOrder(["atlas", "hearth"]);
    expect(prefs.sortedNav.value[0].id).toBe("atlas");
    prefs.setNavOrder([]);
  });

  // Bug caught: the player tab bar ignoring the campaign's system, so a Generic
  // campaign's players keep Character/Spellbook/Bestiary tabs that open 5e pages.
  it("drops the 5e tabs in a system that offers none of them, keeping the neutral ones", () => {
    const withFiveE = usePlayerNavPrefs().sortedNav.value.map((i) => i.id);
    expect(withFiveE).toEqual(expect.arrayContaining(["character", "spells", "inventory", "party", "bestiary", "rules"]));
    game.generic = true;
    const ids = usePlayerNavPrefs().sortedNav.value.map((i) => i.id);
    for (const id of ["character", "spells", "inventory", "bestiary", "rules"]) expect(ids).not.toContain(id);
    // The People tab holds the NPC ledger, which every system has.
    expect(ids).toEqual(expect.arrayContaining(["hearth", "journal", "atlas", "party"]));
  });

  // Bug caught: filtering only the default list, so a saved order that names a hidden tab revives it.
  it("keeps a hidden tab out even when a saved order lists it", () => {
    game.generic = true;
    const prefs = usePlayerNavPrefs();
    prefs.setNavOrder(["spells", "hearth"]);
    const ids = prefs.sortedNav.value.map((i) => i.id);
    expect(ids).not.toContain("spells");
    prefs.setNavOrder([]);
  });
});

describe("usePlayerNavPrefs default order from the character (#1437 y4)", () => {
  const caster = { id: "m1", spell_slots: [{ level: 1, max: 2, used: 0, pool: "spellcasting", recovery: "long" }] };
  const rogue = { id: "m1", spell_slots: [] };
  const bar = () => usePlayerNavPrefs().sortedNav.value.slice(0, 4).map((i) => i.id);
  const casterBar = ["hearth", "character", "spells", "inventory"];
  const plainBar = ["hearth", "character", "inventory", "journal"];

  beforeEach(() => {
    setActivePinia(createPinia());
    session.isPlayer = true;
    session.memberId = "m1";
    rules.rows = undefined;
    game.generic = false;
  });

  // Bug caught: the bar ignoring the character's slots.
  it.each([
    ["a caster", caster, casterBar],
    ["a non-caster", rogue, plainBar],
  ])("pins the tabs for %s", (_name, member, expected) => {
    roster.rows = [member];
    expect(bar()).toEqual(expected);
  });

  // Bug caught: reading some other hero's slots instead of the one this account plays (or the DM previews).
  it("reads the previewed character over the account's own", () => {
    roster.rows = [rogue, { ...caster, id: "m2" }];
    useTableUiStore().enterTablePlay("m2");
    expect(bar()).toEqual(casterBar);
  });

  // Bug caught: a caster's tabs swapping places on every reload, between first paint and the party arriving.
  it("keeps the last seen kind while the party loads, per character", () => {
    roster.rows = [caster];
    bar();
    roster.rows = undefined;
    expect(bar()).toEqual(casterBar);
    session.memberId = "m9";
    expect(bar()).toEqual(plainBar);
  });

  // Bug caught: the bar staying on its first guess after the party lands.
  it("redraws when the party arrives", () => {
    const prefs = usePlayerNavPrefs();
    const lead = () => prefs.sortedNav.value.slice(0, 4).map((i) => i.id);
    expect(lead()).toEqual(plainBar);
    roster.arrive([caster]);
    expect(lead()).toEqual(casterBar);
  });

  // Bug caught: a stale cache outliving the data, e.g. a character rebuilt without slots.
  it("believes the party over the cache once it has arrived", () => {
    roster.rows = [caster];
    bar();
    roster.rows = [rogue];
    expect(bar()).toEqual(plainBar);
  });

  // Bug caught: the character's default overwriting an order the player chose.
  it("keeps a saved order over the character's default, and returns to the default on an empty one", () => {
    roster.rows = [caster];
    const prefs = usePlayerNavPrefs();
    prefs.setNavOrder(["journal", "hearth", "atlas", "calendar"]);
    expect(prefs.sortedNav.value.slice(0, 2).map((i) => i.id)).toEqual(["journal", "hearth"]);
    prefs.setNavOrder([]);
    expect(prefs.sortedNav.value.slice(0, 4).map((i) => i.id)).toEqual(casterBar);
  });

  // Bug caught: an account with no character sending a party read just to draw its bar.
  it("asks for the party only when there is a character to read", () => {
    usePlayerNavPrefs();
    expect(roster.enabled.at(-1)?.()).toBe(true);
    session.memberId = null;
    usePlayerNavPrefs();
    expect(roster.enabled.at(-1)?.()).toBe(false);
  });
});
