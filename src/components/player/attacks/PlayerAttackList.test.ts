import { flushPromises, mount } from "@vue/test-utils";
import { type Directive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerAttackList from "./PlayerAttackList.vue";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";
import type { PartyMember } from "@/types/party.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";
import type { StatBlockEntry } from "@/types/statBlock.types";
import { testRolls } from "@/test/characterRolls";

const promptRoll = vi.fn();
const inventory = ref<unknown[]>([]);
const stored = ref<unknown[]>([]);
const throwWeapon = vi.fn();
const updateMember = vi.fn();

vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/items/usePartyInventory", () => ({
  usePartyInventory: () => ({ data: inventory }),
  useUpdateInventoryItem: () => ({ mutate: vi.fn() }),
  useRemoveInventoryItem: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/composables/items/useItems", () => ({ usePlayerItemProjection: () => ({ data: ref(null) }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [] }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ items: stored }) }));
vi.mock("@/composables/encounters/useThrownWeapon", () => ({ useThrownWeapon: () => ({ throwWeapon }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ is2024: ref(true) }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: updateMember }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));

const rollMode: Directive = {
  mounted(el, binding) {
    el.addEventListener("click", () => binding.value(null, new Event("click")));
  },
};

// STR 16 (+3), proficiency +2.
const member = { id: "m1", name: "Bram", str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, conditions: [], weapon_masteries: [], custom_attacks: [], spell_slots: [] } as unknown as PartyMember;

function row(over: Record<string, unknown>) {
  return { id: "w1", name: "Weapon", quantity: 1, carried_by: "m1", location: "equipped", slot: "main_hand", is_equipped: true, is_container: false, container_id: null, is_identified: true, is_attuned: false, item_id: null, library_item_id: null, current_charges: null, ...over };
}
function item(over: Record<string, unknown>) {
  return { item_type: "weapon", subtype: null, tags: [], properties: [], requires_attunement: false, mechanics: {}, charges: null, damage_rolls: [{ dice: "1d8", type: "slashing" }], ...over };
}
function hold(entry: Record<string, unknown>, quantity = 1) {
  inventory.value = [row({ item_id: "x", name: entry.name, quantity })];
  stored.value = [item({ id: "x", ...entry })];
}

function mountList(props: { density?: "full" | "compact"; who?: PartyMember; wildshapeMonster?: PlayerVisibleMonster } = {}) {
  const who = props.who ?? member;
  return mount(PlayerAttackList, {
    props: { member: who, rolls: testRolls(who), features: { granted: ref([]) } as never, density: props.density ?? "compact", wildshapeMonster: props.wildshapeMonster },
    global: { directives: { "roll-mode": rollMode }, stubs: { UnarmedDamageLabel: true, DamageRiderPicker: true } },
  });
}
const button = (w: ReturnType<typeof mountList>, text: string) => w.findAll("button").find((b) => b.text().includes(text));

beforeEach(() => {
  inventory.value = [];
  stored.value = [];
  promptRoll.mockReset();
  promptRoll.mockResolvedValue({ total: 15, modifier: 5, label: "x", breakdown: [{ val: 10, dropped: false }], isCrit: false, isFumble: false });
  throwWeapon.mockReset();
  updateMember.mockReset();
  updateMember.mockResolvedValue(undefined);
});

describe("PlayerAttackList compact (the Hearth)", () => {
  it("leaves out the Improvised Weapon, which the Combat tab keeps", () => {
    expect(mountList().text()).not.toContain("Improvised Weapon");
    expect(mountList({ density: "full" }).text()).toContain("Improvised Weapon");
  });

  it("leaves out the weapon mastery toggle of a 2024 campaign", () => {
    hold({ name: "Longsword", mastery: "sap" });
    expect(mountList({ density: "full" }).text()).toContain("Mastery:");
    expect(mountList().text()).not.toContain("Mastery:");
  });

  // Hearth frame: "melee, versatile" under the Longsword, "melee or thrown 20/60" under the Handaxe.
  it("says under each name how the weapon is delivered, the throw's range included", () => {
    hold({ name: "Longsword", properties: ["versatile"] });
    expect(mountList().text()).toContain("melee, versatile");
    hold({ name: "Handaxe", properties: ["thrown"], weapon_range: "20/60 ft." });
    expect(mountList().text()).toContain("melee or thrown 20/60");
  });

  it("still says an off-hand attack takes the bonus action", () => {
    inventory.value = [row({ id: "w1", item_id: "ss", name: "Shortsword" }), row({ id: "w2", item_id: "dg", name: "Dagger", slot: "off_hand" })];
    stored.value = [item({ id: "ss", name: "Shortsword", properties: ["light"] }), item({ id: "dg", name: "Dagger", properties: ["light"] })];
    expect(mountList().text()).toContain("Bonus action");
  });

  it("throws in one tap and takes the weapon out of the hand", async () => {
    hold({ name: "Javelin", properties: ["thrown"] }, 3);
    const w = mountList();
    await button(w, "Throw")!.trigger("click");
    await flushPromises();
    expect(throwWeapon).toHaveBeenCalledTimes(1);
  });

  it("does not let a bow without arrows be fired, and says why", () => {
    hold({ name: "Longbow", subtype: "longbow", properties: ["ammunition"] });
    const w = mountList();
    expect(w.text()).toContain("no ammo");
    expect(button(w, "Attack")!.attributes("disabled")).toBeDefined();
  });

  it("opens the damage rider panel from the damage button", async () => {
    hold({ name: "Longsword" });
    const w = mountList();
    await button(w, "1d8+3")!.trigger("click");
    expect(w.findComponent(DamageRiderPicker).props("label")).toBe("Longsword · Damage (slashing)");
  });

  // Hearth frame: the unarmed damage button reads "5 bludgeoning", with no verb.
  it("writes the unarmed damage button as number and type", () => {
    expect(button(mountList(), "bludgeoning")!.text()).not.toContain("Damage");
  });

  it("lists custom attacks without their add, edit and delete controls, and an attack ends hiding", async () => {
    const who = { ...member, conditions: [{ name: "Hidden" }], custom_attacks: [{ id: "a", name: "Tail Whip", attack_bonus: 5, damage: "1d6", damage_type: "bludgeoning" }] } as unknown as PartyMember;
    const w = mountList({ who });
    expect(w.text()).toContain("Tail Whip");
    expect(w.text()).not.toContain("Add attack");
    expect(w.findAll("button")).toHaveLength(4); // Tail Whip and Unarmed Strike, attack and damage each
    await button(w, "Attack")!.trigger("click");
    await flushPromises();
    expect(updateMember).toHaveBeenCalledWith({ id: "m1", update: { conditions: [] } });
  });
});

describe("PlayerAttackList compact while wildshaped", () => {
  const entry = (name: string, structured: StatBlockEntry["structured"]): StatBlockEntry => ({ name, description: `${name} long prose.`, structured });
  const bite = entry("Bite", { kind: "attack", attack: { delivery: "melee", bonus: 4, hit: [{ dice: "2d6+2", type: "piercing" }] }, source: "parsed" });
  const beast = (actions: StatBlockEntry[], bonus_actions: StatBlockEntry[] = []) => ({ id: "b", name: "Wolf", stat_block: { actions, bonus_actions } }) as unknown as PlayerVisibleMonster;

  it("lists what can be rolled, without prose or the entries that are only prose", () => {
    const w = mountList({ wildshapeMonster: beast([bite, entry("Keen Smell", { kind: "other", source: "parsed" })]) });
    expect(w.text()).toContain("Bite");
    expect(w.text()).not.toContain("long prose");
    expect(w.text()).not.toContain("Keen Smell");
    expect(button(w, "2d6+2")!.text()).toBe("2d6+2 piercing");
  });

  it("says which rows cost the bonus action", () => {
    expect(mountList({ wildshapeMonster: beast([], [bite]) }).text()).toContain("bonus action");
  });

  it("draws nothing for a form with nothing to roll", () => {
    const w = mountList({ wildshapeMonster: beast([entry("Keen Smell", { kind: "other", source: "parsed" })]) });
    expect(w.find("div").exists()).toBe(false);
  });
});
