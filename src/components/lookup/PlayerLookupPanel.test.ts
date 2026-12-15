// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref } from "vue";

/** Every read a player's search makes. Each call is counted: none may happen before there is something to look for. */
const { reads, data, lacks } = vi.hoisted(() => {
  const data: Record<string, unknown> = {};
  const reads: string[] = [];
  /** Features the campaign's system does not offer. */
  const lacks = new Set<string>();
  return { reads, data, lacks };
});

/** A vue-query result over `data[name]`, noting that it was asked for. */
function read(name: string) {
  reads.push(name);
  return { data: computed(() => data[name]), isLoading: ref(false), isError: ref(false) };
}

vi.mock("@/composables/features/useCharacterFeatures", () => ({
  useCharacterFeatures: () => (reads.push("features"), { granted: ref([]), isPending: ref(false), error: ref(null) }),
}));
vi.mock("@/composables/party/useCharacterSpells", () => ({ useCharacterSpellsWithDetails: () => read("spells") }));
vi.mock("@/composables/items/usePartyInventory", () => ({ usePartyInventory: () => read("inventory") }));
vi.mock("@/composables/notes/usePlayerJournal", () => ({ useMyJournalEntries: () => read("journal"), JOURNAL_CATEGORIES: {} }));
vi.mock("@/composables/notes/useNotes", () => ({ usePlayerVisibleNotes: () => read("notes") }));
vi.mock("@/composables/sessions/usePlayerSessions", () => ({ usePlayerSessions: () => read("sessions") }));
vi.mock("@/composables/sessions/useRecapNote", () => ({
  usePlayerRecapNoteIds: () => (reads.push("recaps"), { recapIds: computed(() => new Set(["recap"])) }),
}));
vi.mock("@/composables/quests/useQuests", () => ({ usePlayerVisibleQuests: () => read("quests") }));
vi.mock("@/scriptorium/public/composables/usePlayerHandouts", () => ({ usePlayerHandouts: () => read("handouts") }));
vi.mock("@/composables/rules/useRules", () => ({
  useLibraryRuleSearch: () => read("compendium"),
  usePlayerVisibleRules: () => read("houseRules"),
}));
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => read("species") }));
vi.mock("@/composables/rules/useBackgrounds", () => ({ useBackgrounds: () => read("backgrounds") }));
vi.mock("@/composables/rules/useCustomClasses", () => ({
  useAllSystemClasses: () => read("systemClasses"),
  useCampaignCustomClasses: () => read("customClasses"),
}));
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({ usePlayerDiscoveries: () => read("discoveries") }));
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({
  usePlayerMonstersByIds: () => (reads.push("monsters"), { data: computed(() => data.monsters), isLoading: ref(false) }),
}));

vi.mock("@/composables/player/usePlayerNavPrefs", () => ({
  useSeatMember: () => ({ memberId: ref("bram"), member: ref({ id: "bram" }) }),
  usePlayerNavPrefs: () => ({ sortedNav: ref([]) }),
}));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: (feature: string) => !lacks.has(feature) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useGlobalSearch", () => ({ failedGroupsMessage: () => "" }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsMobile: () => ref(true) }));
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(true) }) }));
vi.mock("vue-router", async () => ({ useRouter: () => ({ push: vi.fn() }), RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub }));

import PlayerLookupPanel from "./PlayerLookupPanel.vue";
import { useCampaignStore } from "@/stores/campaign";
import { useLookupUiStore } from "@/stores/ui/lookup";
import { usePlayerUiStore } from "@/stores/ui/player";

const body = () => new DOMWrapper(document.body);
const sheetText = () => body().get('[data-testid="lookup-sheet"]').text();
let wrapper: VueWrapper;

async function search(query: string) {
  await body().get('[data-testid="lookup-box"]').setValue(query);
  await flushPromises();
}

describe("PlayerLookupPanel", () => {
  beforeEach(async () => {
    setActivePinia(createPinia());
    reads.length = 0;
    lacks.clear();
    for (const key of Object.keys(data)) delete data[key];
    data.monsters = new Map();
    useLookupUiStore().openPanel();
    wrapper = mount(PlayerLookupPanel, { attachTo: document.body, global: { stubs: { SearchDrillIn: true } } });
    await flushPromises();
  });
  afterEach(() => {
    wrapper.unmount();
    document.body.innerHTML = "";
  });

  // Bug caught: every player page load, or the first letter, sending the whole set of search reads.
  it("reads nothing until two characters are typed", async () => {
    await search("r");
    expect(reads).toEqual([]);
    await search("ro");
    expect(reads).toContain("inventory");
  });

  // Bug caught: the party's whole inventory offered as the player's own things.
  it("finds only the pack of the player's own character", async () => {
    data.inventory = [
      { id: "i1", name: "Rope of Bram", quantity: 1, carried_by: "bram" },
      { id: "i2", name: "Rope of Mira", quantity: 1, carried_by: "mira" },
      { id: "i3", name: "Rope in the stash", quantity: 1, carried_by: null },
    ];
    await search("rope");
    expect(sheetText()).toContain("Rope of Bram");
    expect(sheetText()).not.toContain("Rope of Mira");
    expect(sheetText()).not.toContain("Rope in the stash");
  });

  // Bug caught: a session's recap sent to the DM Notes tab, which leaves recaps out, so the page does not hold it.
  it("opens a recap on Sessions and any other note on DM Notes", async () => {
    data.notes = [
      { id: "recap", title: "Sugar in the wells", content: "", session_id: null },
      { id: "other", title: "Sugar prices", content: "", session_id: null },
    ];
    await search("sugar");
    const opensOn = async (name: string) => {
      await body().findAll("button").find((b) => b.text().includes(name))!.trigger("click");
      await flushPromises();
      const href = body().findAll("a").find((a) => a.text().includes("Open page"))!.attributes("href");
      await body().findAll("button").find((b) => b.text().includes("Back"))!.trigger("click");
      return href;
    };
    expect(await opensOn("Sugar in the wells")).toBe("/play/journal?tab=sessions");
    expect(await opensOn("Sugar prices")).toBe("/play/journal?tab=dm-notes");
  });

  // Bug caught: a system with no bestiary or spellbook still listing what was once seen or written down for it.
  it("leaves out what the campaign's system does not have", async () => {
    lacks.add("bestiary").add("party");
    data.discoveries = [{ id: "d1", library_monster_id: "srd_owlbear", monster_id: null }];
    data.monsters = new Map([["srd_owlbear", { id: "srd_owlbear", name: "Owlbear", image_url: null }]]);
    data.inventory = [{ id: "i1", name: "Owl feather", quantity: 1, carried_by: "bram" }];
    await search("owl");
    expect(sheetText()).not.toContain("Owlbear");
    expect(sheetText()).not.toContain("Owl feather");
  });

  // Bug caught: homebrew a DM kept for another campaign named in this table's search.
  it("leaves out a species kept for another campaign", async () => {
    useCampaignStore().activeCampaignId = "kind-country";
    data.species = [
      { id: "s1", name: "Glassfolk of the coast", campaign_id: "lantern-coast" },
      { id: "s2", name: "Glassfolk of the hills", campaign_id: "kind-country" },
      { id: "s3", name: "Glassfolk", campaign_id: null },
    ];
    await search("glass");
    expect(sheetText()).toContain("Glassfolk of the hills");
    expect(sheetText()).not.toContain("Glassfolk of the coast");
  });

  // Bug caught: a creature opened in the DM's monster reader, stat block and all, instead of leading to the Bestiary.
  it("shows a creature as a card that opens the Bestiary searched for it", async () => {
    data.discoveries = [{ id: "d1", library_monster_id: "srd_owlbear", monster_id: null }];
    data.monsters = new Map([["srd_owlbear", { id: "srd_owlbear", name: "Owlbear", image_url: null }]]);
    await search("owl");
    await body().findAll("button").find((b) => b.text().includes("Owlbear"))!.trigger("click");
    await flushPromises();
    expect(useLookupUiStore().subject).toBeNull();
    const link = body().findAll("a").find((a) => a.text().includes("Open page"))!;
    expect(link.attributes("href")).toBe("/play/bestiary");
    await link.trigger("click");
    expect(usePlayerUiStore().playerBestiarySearch).toBe("Owlbear");
    expect(useLookupUiStore().open).toBe(false);
  });
});
