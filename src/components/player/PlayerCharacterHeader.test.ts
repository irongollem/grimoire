// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { PartyMember } from "@/types/party.types";
import { testRolls } from "@/test/characterRolls";

const update = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: update }) }));
vi.mock("@/composables/features/useSpeciesGrants", () => ({ useMemberSpeciesGrants: () => ({ features: ref([]) }) }));
vi.mock("@/composables/rules/useSpecies", () => ({ useAllSpecies: () => ({ data: ref([]) }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ref(false) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(false) }) }));
// The scores in effect (`useCharacterD20`): the character's own here, so a test states a Dexterity on the member and reads it back.
vi.mock("@/composables/party/useCharacterRolls", async () => {
  const { computed, toValue } = await import("vue");
  return { useCharacterD20: (member: unknown) => ({ effectiveScores: computed(() => toValue(member as () => unknown)) }) };
});
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: ref({ mode: "none", features: [] }) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useClassHitDice", () => ({ useClassHitDice: () => ({ hitDieOf: () => null }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ endConcentration: vi.fn() }) }));
vi.mock("@/composables/party/useFormPortraits", () => ({ useFormPortraits: () => () => null }));
const forms = vi.hoisted(() => ({ byId: new Map<string, unknown>() }));
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({ usePlayerMonstersByIds: () => ({ data: ref(forms.byId) }) }));
const levels = vi.hoisted(() => ({ ready: false, action: null as string | null, grantAction: null as string | null }));
const grant = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useLevelUp", () => ({
  useLevelUp: () => ({ ready: ref(levels.ready), action: ref(levels.action), grantAction: ref(levels.grantAction) }),
}));
vi.mock("@/composables/party/useLevelGrants", () => ({ useGrantLevels: () => ({ mutateAsync: grant, isPending: ref(false) }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: (_e: unknown, fallback: string) => fallback }) }));
vi.mock("@/composables/party/useArmorClass", () => ({
  useMemberArmorClass: () => ({ ac: ref(10), breakdown: ref({ total: 10, parts: [], notes: [] }) }),
}));

import PlayerCharacterHeader from "./PlayerCharacterHeader.vue";

const member = {
  id: "m1", name: "Wren", campaign_id: null, ruleset: "2014", conditions: [], curses: [], level: 3, current_hp: 5, max_hp: 10, temp_hp: 0,
  str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, class_choices: {}, speed: 30, experience_points: 0, origin_grants: { species: null, background: null },
} as unknown as PartyMember;

let wrapper: ReturnType<typeof mount> | null = null;
beforeEach(() => {
  setActivePinia(createPinia());
  update.mockReset();
  grant.mockReset().mockResolvedValue(undefined);
  levels.ready = false;
  levels.action = null;
  levels.grantAction = null;
});
afterEach(() => { wrapper?.unmount(); wrapper = null; });

async function openPicker(m: PartyMember) {
  wrapper = mount(PlayerCharacterHeader, {
    props: { member: m, rolls: testRolls(m) },
    attachTo: document.body,
    global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true } },
  });
  await wrapper.find('button[aria-label="Condition"], button[title="Add condition"]').trigger("click");
  await flushPromises();
}

const chip = (label: string) => Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

describe("PlayerCharacterHeader condition picker", () => {
  // Bug caught: Mage Armor missing from the sheet's picker, so a player could not put it on their character.
  it("offers Mage Armor under Spell effects, and putting it on writes the condition", async () => {
    await openPicker(member);
    expect(document.body.textContent).toContain("Spell effects");
    chip("Mage Armor")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flushPromises();
    expect(update).toHaveBeenCalledWith({ id: "m1", update: { conditions: [{ name: "Mage Armor" }] } });
  });

  // Bug caught: Mage Armor offered again while it is on (a second record of the same name).
  it("does not let Mage Armor be added twice", async () => {
    await openPicker({ ...member, conditions: [{ name: "Mage Armor" }] } as PartyMember);
    expect(chip("Mage Armor")?.hasAttribute("disabled")).toBe(true);
  });
});

describe("PlayerCharacterHeader defenses", () => {
  const mountWith = (m: PartyMember) =>
    mount(PlayerCharacterHeader, {
      props: { member: m, rolls: testRolls(m) },
      global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true } },
    });

  // Bug caught: the sheet said nothing of what the rules now count, so a player could not see why damage was halved.
  it("names what a condition on the character resists, and draws nothing for a character with no defenses", () => {
    wrapper = mountWith({ ...member, conditions: [{ name: "Petrified" }] } as PartyMember);
    expect(wrapper.find("[data-defenses]").text()).toContain("all damage");
    wrapper.unmount();
    wrapper = mountWith(member);
    expect(wrapper.find("[data-defenses]").exists()).toBe(false);
  });
});

// Bug: the form's block was read from `monsters`, which a player may not read, so a DM-made beast gave its player no defenses.
describe("PlayerCharacterHeader defenses while Wild Shaped", () => {
  afterEach(() => forms.byId.clear());

  it("shows what the form read the player's way resists", () => {
    forms.byId.set("beast-1", { id: "beast-1", stat_block: { defenses: { resistances: [{ types: ["fire"] }], immunities: [], vulnerabilities: [], condition_immunities: [] } } });
    wrapper = mount(PlayerCharacterHeader, {
      props: { member, rolls: testRolls(member), wildshape: { monster_id: "beast-1", beast_name: "Ash Hound", beast_hp: 10, beast_max_hp: 10, beast_ac: 12 } as never },
      global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true } },
    });
    expect(wrapper.find("[data-defenses]").text()).toContain("fire");
  });
});

describe("PlayerCharacterHeader speed", () => {
  const mountWith = (m: PartyMember, props: Record<string, unknown> = {}, rolls = testRolls(m)) =>
    mount(PlayerCharacterHeader, {
      props: { member: m, rolls, ...props },
      global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true } },
    });
  const tile = (w: ReturnType<typeof mount>) => w.findAll("dl > div").find((d) => d.text().includes("Speed"))!;
  const fastMovement = { feature: { id: "fm", name: "Fast Movement" }, mechanics: { passive: [{ kind: "speed", mode: "walk", op: "add", value: [{ kind: "flat", value: 10 }] }] } } as never;

  // Bug: the tile printed the stored number, so Fast Movement never reached the sheet and the reason was nowhere to read.
  it("counts what the character's features add, and names it in the tile's title", () => {
    wrapper = mountWith(member, {}, testRolls(member, { features: [fastMovement], ruleset: "2024" }));
    expect(tile(wrapper).text()).toContain("40");
    expect(tile(wrapper).find("dd").attributes("title")).toBe("40 ft (Fast Movement)");
  });

  // Bug: a Grappled character's sheet kept saying it could walk.
  it("a condition that stops the character shows 0", () => {
    const grappled = { ...member, conditions: [{ name: "Grappled" }] } as PartyMember;
    wrapper = mountWith(grappled, {}, testRolls(grappled, { ruleset: "2024" }));
    expect(tile(wrapper).text()).toContain("0");
    expect(tile(wrapper).text()).not.toContain("30");
  });

  // Bug: the species' fly speed had no place on the sheet, so only the walk was ever read out.
  it("says the other movements in a line of their own", () => {
    const winged = { ...member, origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null }, background: null } } as PartyMember;
    wrapper = mountWith(winged);
    expect(wrapper.find("[data-testid=other-speeds]").text()).toContain("fly 50 ft");
    wrapper.unmount();
    wrapper = mountWith(member);
    expect(wrapper.find("[data-testid=other-speeds]").exists()).toBe(false);
  });

  // Bug: a shaped druid walked at its own speed, or kept its species' fly speed, beside the beast's.
  it("while Wild Shaped the form's speeds replace the character's", () => {
    const shaped = { ...member, origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null }, background: null } } as PartyMember;
    const wildshape = { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 16 };
    wrapper = mountWith(shaped, { wildshape, beastSpeed: "40 ft." });
    expect(tile(wrapper).text()).toContain("40");
    expect(wrapper.find("[data-testid=other-speeds]").exists()).toBe(false);
  });
});

// #1298: a level is held only when the DM hands it out; the sheet says so in each viewer's terms.
describe("PlayerCharacterHeader level grants", () => {
  const mountSheet = (m: PartyMember) =>
    mount(PlayerCharacterHeader, {
      props: { member: m, rolls: testRolls(m) },
      global: { stubs: { RestButtons: true, PlayerHpControls: true, AcBreakdownPopover: true, SubclassVariantControl: true, MiniPortraitOverlay: true, FocalImage: true, PlayerConditions: true, RouterLink: { template: "<a><slot /></a>" } } },
    });

  // Bug: a player with an earned level saw a Level Up link (or nothing) instead of being told the DM hands it out.
  it("tells a player who has earned a level that the DM hands it out, with nothing to press", () => {
    levels.grantAction = "wait";
    wrapper = mountSheet(member);
    expect(wrapper.text()).toContain("You've earned a level. Your DM hands it out.");
    expect(wrapper.text()).not.toContain("Level up");
  });

  it("gives the DM of a character nobody else plays a Give a level button that grants one level", async () => {
    levels.grantAction = "give";
    wrapper = mountSheet(member);
    const button = wrapper.findAll("button").find((b) => b.text() === "Give a level");
    await button?.trigger("click");
    expect(grant).toHaveBeenCalledWith({ memberId: "m1" });
  });

  // Bug: the count of held levels was lost, so a player with two to spend saw the same label as with one.
  it("names how many levels a player holds when it is more than one", () => {
    levels.ready = true;
    levels.action = "player";
    wrapper = mountSheet({ ...member, unspent_levels: 2 } as PartyMember);
    expect(wrapper.text()).toContain("Level up (2)");
    wrapper.unmount();
    wrapper = mountSheet({ ...member, unspent_levels: 1 } as PartyMember);
    expect(wrapper.text()).toContain("Level up");
    expect(wrapper.text()).not.toContain("Level up (");
  });
});
