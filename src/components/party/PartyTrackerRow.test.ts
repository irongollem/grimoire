import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLowArt } from "@/composables/useLowArt";
import PartyTrackerRow from "./PartyTrackerRow.vue";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import type { Companion } from "@/types/companion.types";
import type { PartyMember } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { jackByMode } from "@/test/jackOfAllTrades";

// These tests are about the card, not the awareness rule: it is off here. The composable, the buttons and the use-all control have their own tests.
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ concentrationAfterDamage: vi.fn(), endConcentration: vi.fn() }) }));
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/party/useAwarenessRolls", () => ({
  useAwarenessRolls: () => ({ enabled: false, rolls: undefined, isError: false }),
  useUseAwarenessRolls: () => ({ isPending: { value: false }, mutate: () => undefined }),
}));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useCampaignJackOfAllTrades: () => ({ jackFor: () => jackByMode("none"), settled: () => Promise.resolve() }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/monsters/usePlayerMonstersByIds", async () => { const { ref } = await import("vue"); return { usePlayerMonstersByIds: () => ({ data: { value: new Map() }, isLoading: ref(false) }) }; });
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: [] } }), useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn(), fromError: (_e: unknown, f: string) => f }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: () => 10, acBreakdownFor: () => ({ total: 10, parts: [{ label: "Base", value: 10 }], notes: [] }) }) }));
vi.mock("@/composables/player/useReadItems", () => ({
  useReadItems: () => ({ isUnread: () => false, markRead: vi.fn() }),
}));
vi.mock("@/composables/features/useGrantedClassFeatures", async (orig) => ({ ...(await orig<object>()), useCampaignGrants: () => ({ ready: { value: true }, grantedFor: () => [], settled: () => Promise.resolve() }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [], isReady: { value: true } }) }));
const monsters = vi.hoisted(() => ({ byId: new Map<string, unknown>() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({ useMonstersByIds: () => ({ data: { value: monsters.byId } }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: () => ({ data: { value: [] } }) }));

const CAMPAIGN_ID = "c1";

/** A party member of the given ruleset and species, at full HP. */
function member(ruleset: RulesetKey, speciesId: string): PartyMember {
  return {
    id: "m1",
    name: "Mira",
    ruleset,
    campaign_id: CAMPAIGN_ID,
    species_id: speciesId,
    conditions: [],
    curses: [],
    saving_throw_proficiencies: [],
    skill_proficiencies: {},
    proficiency_bonus: 2,
    level: 3,
    unspent_levels: 0,
    class_choices: {},
    origin_grants: { species: null, background: null },
    speed: 30,
    str: 10,
    dex: 10,
    con: 10,
    cha: 10,
    wis: 10,
    int: 10,
    current_hp: 10,
    max_hp: 10,
    temp_hp: 0,
    current_location_id: null,
  } as unknown as PartyMember;
}

/** Mounts the row with its heavier panels stubbed. */
function mountRow(m: PartyMember, speciesName: string | null, caretakerName: string | null = null, companions: Companion[] = []) {
  return mount(PartyTrackerRow, {
    props: {
      member: m,
      speciesName,
      locationNameMap: new Map(),
      classLabel: "Wizard",
      levelDisplay: 3,
      companions,
      caretakerName,
    },
    global: {
      stubs: {
        PartyConditionsPanel: true,
        PartyDeathSaves: true,
        CompanionCard: true,
        PlayerJournalDmModal: true,
        FocalImage: true,
      },
    },
  });
}

// The parent resolves species for the whole party in one query (useSpeciesNames)
// and hands each row its name; the row only renders it.
describe("PartyTrackerRow species name", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useCampaignStore();
    store.activeCampaignId = CAMPAIGN_ID;
    store.activeCampaign = { id: CAMPAIGN_ID, game_system: "dnd5e-2014" } as Campaign;
  });

  it("shows the species of a 2024 character seated at a 2014 campaign", () => {
    const wrapper = mountRow(member("2024", "sp-2024"), "Species of 2024");
    expect(wrapper.text()).toContain("Species of 2024 · Wizard · Lv3");
  });

  it("still resolves a species of the campaign's own edition", () => {
    const wrapper = mountRow(member("2014", "sp-2014"), "Species of 2014");
    expect(wrapper.text()).toContain("Species of 2014 · Wizard · Lv3");
  });
});

// A form assumed on the player sheet copied the library row's bare
// `image_url`, which is null for a beast whose picture lives in the art
// tables, so a druid shaped as a Dire Wolf showed the placeholder here
// (5 Oct 2026). The tracker now draws the beast's picture as it reads now.
describe("PartyTrackerRow wild-shaped portrait", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useCampaignStore().activeCampaignId = CAMPAIGN_ID;
    monsters.byId.clear();
  });

  /** Creates a Dire Wolf form fixture with a saved portrait URL, or null to test missing art. */
  function shaped(beast_image_url: string | null): PartyMember {
    return {
      ...member("2014", "sp-2014"),
      wildshape_state: {
        monster_id: "srd_dire-wolf", beast_name: "Dire Wolf", beast_image_url,
        beast_hp: 37, beast_max_hp: 37, beast_ac: "14",
      },
    } as PartyMember;
  }

  it("draws the beast's art even when the form copied no picture", () => {
    monsters.byId.set("srd_dire-wolf", { id: "srd_dire-wolf", image_url: "https://cdn.test/dire-wolf.webp", stat_block: {} });
    const wrapper = mountRow(shaped(null), "Firbolg");
    expect(wrapper.findComponent({ name: "FocalImage" }).attributes("src")).toBe("https://cdn.test/dire-wolf.webp");
  });

  it("falls back to the form's own copy until the beast resolves", () => {
    const wrapper = mountRow(shaped("https://cdn.test/copied.webp"), "Firbolg");
    expect(wrapper.findComponent({ name: "FocalImage" }).attributes("src")).toBe("https://cdn.test/copied.webp");
  });
});

describe("PartyTrackerRow caretaker chip", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useCampaignStore().activeCampaignId = CAMPAIGN_ID;
  });

  it("says who is playing a minded character", () => {
    expect(mountRow(member("2014", "s"), null, "Tomas").text()).toContain("with Tomas");
  });

  it("shows no chip when nobody is minding it", () => {
    expect(mountRow(member("2014", "s"), null).text()).not.toContain("with ");
  });
});

describe("PartyTrackerRow companions", () => {
  // Bug: the card asks for a companion without saying whose (#1437).
  it.each([
    ["+ Add Companion", [] as Companion[]],
    ["+ Add", [{ id: "c1", name: "A", owner_party_member_id: "m1", source_type: "custom", source_monster_id: null, source_npc_id: null } as Companion]],
  ])("'%s' asks for a companion for this hero", async (label, companions) => {
    const w = mountRow(member("2014", "s1"), null, null, companions);
    await w.findAll("button").find((b) => b.text() === label)!.trigger("click");
    expect(w.emitted("open-companion-form")).toEqual([[null, "m1"]]);
  });

  beforeEach(() => {
    setActivePinia(createPinia());
    useCampaignStore().activeCampaignId = CAMPAIGN_ID;
  });

  it("links a companion to the monster it was built from, and to nothing for a custom one", () => {
    monsters.byId.set("mon-1", { id: "mon-1", name: "Wolf", stat_block: {} });
    const cards = mountRow(member("2014", "s"), null, null, [
      { id: "c1", name: "A", owner_party_member_id: "m1", source_type: "monster", source_monster_id: "mon-1", source_npc_id: null } as Companion,
      { id: "c2", name: "B", owner_party_member_id: "m1", source_type: "custom", source_monster_id: null, source_npc_id: null } as Companion,
    ]).findAllComponents({ name: "CompanionCard" });
    expect(cards.map((c) => [c.props("sourceName"), c.props("sourceLink")])).toEqual([["Wolf", "/bestiary/mon-1"], ["", ""]]);
    monsters.byId.clear();
  });
});

// Bug: a DM who turned low art on still gets the 125 px portrait slab (and its download) on every hero.
describe("PartyTrackerRow in low art", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useLowArt().setLowArt(true);
  });
  afterEach(() => {
    useLowArt().setLowArt(false);
  });

  it("draws no portrait and lets the name head the row", () => {
    const w = mountRow({ ...member("2024", "sp"), portrait_url: "/hero.webp" } as PartyMember, "Elf");
    expect(w.find("focal-image-stub").exists()).toBe(false);
    expect(w.text()).toContain("Mira");
  });

  it("keeps the portrait when low art is off", () => {
    useLowArt().setLowArt(false);
    const w = mountRow({ ...member("2024", "sp"), portrait_url: "/hero.webp" } as PartyMember, "Elf");
    expect(w.find("focal-image-stub").exists()).toBe(true);
  });
});

// The tracker's speed is the rules' answer (`characterSpeeds`), not the stored number.
describe("PartyTrackerRow speed", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useCampaignStore();
    store.activeCampaignId = CAMPAIGN_ID;
    store.activeCampaign = { id: CAMPAIGN_ID, game_system: "dnd5e-2014" } as Campaign;
    monsters.byId = new Map();
  });
  const speedOf = (m: PartyMember) => mountRow(m, null).findAll("span.flex").find((d) => d.text().startsWith("Speed"))?.text() ?? "";

  // Bug: the row printed `member.speed`, so a Grappled character read as walking and a winged one had no wings.
  it("counts the species' other movements and the character's conditions", () => {
    const winged = { ...member("2014", "sp"), origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null }, background: null } } as PartyMember;
    expect(speedOf(winged)).toContain("30 ft, fly 50 ft");
    expect(speedOf({ ...winged, conditions: [{ name: "Grappled" }] } as PartyMember)).toContain("0 ft, fly 0 ft");
  });

  // Bug: a shaped druid read its own walk and its species' wings while wearing the beast.
  it("a Wild Shape form's speeds replace the member's", () => {
    monsters.byId = new Map([["wolf", { stat_block: { speed: "40 ft.", str: 12, dex: 15, con: 12 } }]]);
    const shaped = {
      ...member("2014", "sp"),
      origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null }, background: null },
      wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 15 },
    } as unknown as PartyMember;
    const text = speedOf(shaped);
    expect(text).toContain("40 ft");
    expect(text).not.toContain("fly");
  });
});
