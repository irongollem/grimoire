import { flushPromises, mount } from "@vue/test-utils";
import type { Directive } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import PlayerCombatTab from "./PlayerCombatTab.vue";
import FeatureActionsCard from "@/components/features/FeatureActionsCard.vue";
import UnarmedDamageLabel from "./UnarmedDamageLabel.vue";
import type { PartyMember } from "@/types/party.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";
import type { StatBlockEntry } from "@/types/statBlock.types";
import { testRolls } from "@/test/characterRolls";

const promptRoll = vi.fn();
const updateMember = vi.hoisted(() => vi.fn());

const sharedFeatures = vi.hoisted(() => ({
  granted: { value: [{ feature: { id: "martial-arts", name: "Martial Arts" }, grant: { kind: "species" }, mechanics: { scaling: { label: "Martial Arts Die", use: "unarmed_die" } }, scalingValue: "d8" }] },
}));
const useCharacterFeatures = vi.hoisted(() => vi.fn(() => sharedFeatures));
vi.mock("@/composables/features/useCharacterFeatures", () => ({ useCharacterFeatures }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/items/usePartyInventory", () => ({ usePartyInventory: () => ({ data: ref([]) }) }));
vi.mock("@/composables/items/useItems", () => ({ usePlayerItemProjection: () => ({ data: ref(null) }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [] }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({ useStoredItemRefs: () => ({ data: ref([]) }) }));
vi.mock("@/composables/encounters/useAmmoConsumption", () => ({ useAmmoConsumption: () => ({ consumeAmmo: vi.fn(), consumeWeaponCharge: vi.fn() }) }));
vi.mock("@/composables/encounters/useThrownWeapon", () => ({ useThrownWeapon: () => ({ throwWeapon: vi.fn() }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: updateMember }) }));

// The real directive wires long-press and right-click; a click is all this test needs.
const rollMode: Directive = {
  mounted(el, binding) {
    el.addEventListener("click", () => {
      const handler = typeof binding.value === "function" ? binding.value : binding.value.on;
      handler(null, new Event("click"));
    });
  },
};

const member = { id: "m1", name: "Wren", str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, conditions: [] } as unknown as PartyMember;

function entry(name: string, structured: StatBlockEntry["structured"]): StatBlockEntry {
  return { name, description: `${name} prose with +9 to hit and 9d9 damage that must be ignored.`, structured };
}

function mountBeast(actions: StatBlockEntry[], who: PartyMember = member) {
  const wildshapeMonster = { id: "w1", name: "Wolf", stat_block: { actions } } as unknown as PlayerVisibleMonster;
  return mount(PlayerCombatTab, {
    props: { member: who, rolls: testRolls(who), wildshapeMonster },
    global: {
      directives: { "roll-mode": rollMode },
      stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, DamageRiderPicker: true, UnarmedDamageLabel: true, PlayerRollModeControl: true },
    },
  });
}

describe("PlayerCombatTab beast actions", () => {
  it("rolls the attack from the structured bonus, not the prose", async () => {
    promptRoll.mockResolvedValue({ total: 15, modifier: 4, label: "x", breakdown: [{ val: 11, dropped: false }], isCrit: false });
    const w = mountBeast([entry("Bite", { kind: "attack", attack: { delivery: "melee", bonus: 4, hit: [{ dice: "2d6+2", type: "piercing" }] }, source: "parsed" })]);
    expect(w.text()).toContain("+4");
    await w.findAll("button").find((b) => b.text().includes("Attack"))?.trigger("click");
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 20: 1 }, modifier: 4 }));
  });

  it("rolls every hit part as one damage roll", async () => {
    promptRoll.mockClear();
    promptRoll.mockResolvedValue({ total: 12, modifier: 3, label: "x", breakdown: [], isCrit: false });
    const w = mountBeast([
      entry("Bite", { kind: "attack", attack: { delivery: "melee", bonus: 4, hit: [{ dice: "2d6+3", type: "piercing" }, { dice: "2d6", type: "poison" }] }, source: "parsed" }),
    ]);
    const damage = w.findAll("button").find((b) => b.text().includes("Damage"));
    expect(damage?.text()).toContain("2d6+3 piercing + 2d6 poison");
    await damage?.trigger("click");
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 6: 4 }, modifier: 3 }));
  });

  it("shows a save as a label with no roll button", () => {
    const w = mountBeast([entry("Breath", { kind: "save", save: { ability: "dex", dc: 14, fail: [], success: "none", conditions: [] }, source: "parsed" })]);
    expect(w.text()).toContain("DC 14 Dex");
    expect(w.findAll("button").filter((b) => b.text().includes("Attack") || b.text().includes("Damage"))).toHaveLength(0);
  });

  it("offers no buttons for an other entry or one flagged for review", () => {
    const w = mountBeast([
      entry("Pack Tactics", { kind: "other", source: "parsed" }),
      entry("Odd", { kind: "other", source: "extracted", review: "bonus not in prose" }),
    ]);
    expect(w.findAll("button").filter((b) => b.text().includes("Attack") || b.text().includes("Damage"))).toHaveLength(0);
  });
});

describe("PlayerCombatTab while wildshaped", () => {
  it("offers no character feature actions, which a beast form does not have", () => {
    expect(mountBeast([]).findComponent(FeatureActionsCard).exists()).toBe(false);
  });
});

describe("PlayerCombatTab under conditions", () => {
  const bite = entry("Bite", { kind: "attack", attack: { delivery: "melee", bonus: 4, hit: [{ dice: "2d6+2", type: "piercing" }] }, source: "parsed" });
  const poisoned = { ...member, conditions: [{ name: "Poisoned" }] } as unknown as PartyMember;
  const clickAttack = async (w: ReturnType<typeof mountBeast>) => {
    await w.findAll("button").find((b) => b.text().includes("Attack"))?.trigger("click");
    await flushPromises();
  };

  beforeEach(() => {
    promptRoll.mockReset();
    promptRoll.mockResolvedValue({ total: 15, modifier: 4, label: "x", breakdown: [{ val: 11, dropped: false }], isCrit: false });
  });

  // PHB 2014 "Poisoned": disadvantage on attack rolls. Bug caught: an attack rolled from the bare bonus, conditions never asked.
  it("a poisoned character's beast attack goes to the prompt with the disadvantage and its reason, untagged", async () => {
    await clickAttack(mountBeast([bite], poisoned));
    const args = promptRoll.mock.calls[0][0];
    expect(args.modes).toEqual(["disadvantage"]);
    expect(args.reasons).toContain("Disadvantage: Poisoned");
    expect(args.label).toBe("Bite · Attack");
  });

  // The button reads the answer: "Dis" beside the number, and the reason as its title.
  it("shows Dis on a poisoned character's attack button and the reason as its title", () => {
    const w = mountBeast([bite], poisoned);
    const button = w.findAllComponents({ name: "AppButton" }).find((c) => c.text().includes("Attack"))!;
    expect(button.text()).toContain("Dis");
    expect(button.props("tooltip")).toContain("Poisoned");
  });

  // Bug caught: an attack or the Hide check scored before the granted features land, a total the chat keeps.
  it("waits for the granted features before it rolls an attack or Hide", async () => {
    let land!: () => void;
    const landed = new Promise<void>((r) => { land = r; });
    const wildshapeMonster = { id: "w1", name: "Wolf", stat_block: { actions: [bite] } } as unknown as PlayerVisibleMonster;
    const w = mount(PlayerCombatTab, {
      props: { member, rolls: testRolls(member, { settled: () => landed }), wildshapeMonster },
      global: { directives: { "roll-mode": rollMode }, stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, DamageRiderPicker: true, UnarmedDamageLabel: true, PlayerRollModeControl: true } },
    });
    await w.findAll("button").find((b) => b.text().includes("Attack"))?.trigger("click");
    await w.findAllComponents({ name: "AppButton" }).find((c) => c.text().includes("Hide"))!.trigger("click");
    await flushPromises();
    expect(promptRoll).not.toHaveBeenCalled();
    land();
    await flushPromises();
    expect(promptRoll).toHaveBeenCalledTimes(2);
  });

  // Bug caught: a beast's ranged attack stated as melee (or the reverse), or "melee or ranged" stated as one of them.
  it("states a beast attack's delivery, and leaves melee-or-ranged unstated so it is offered", async () => {
    const ranged = { feature: { id: "r", name: "Sharpshooter" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", delivery: "ranged" } }] } };
    const mk = (delivery: "melee" | "ranged" | "melee_or_ranged") => entry("Strike", { kind: "attack", attack: { delivery, bonus: 4, hit: [{ dice: "1d6", type: "piercing" }] }, source: "parsed" });
    const run = async (delivery: "melee" | "ranged" | "melee_or_ranged") => {
      promptRoll.mockClear();
      const wildshapeMonster = { id: "w1", name: "Wolf", stat_block: { actions: [mk(delivery)] } } as unknown as PlayerVisibleMonster;
      const w = mount(PlayerCombatTab, {
        props: { member, rolls: testRolls(member, { features: [ranged] as never }), wildshapeMonster },
        global: { directives: { "roll-mode": rollMode }, stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, DamageRiderPicker: true, UnarmedDamageLabel: true, PlayerRollModeControl: true } },
      });
      await w.findAll("button").find((b) => b.text().includes("Attack"))?.trigger("click");
      await flushPromises();
      return promptRoll.mock.calls[0][0];
    };
    expect((await run("ranged")).modes).toEqual(["advantage"]);
    expect((await run("melee")).modes).toEqual([]);
    const either = await run("melee_or_ranged");
    expect(either.modes).toEqual([]);
    expect(either.offers).toHaveLength(1);
  });

  // Bug caught: an unarmed strike or an improvised weapon rolled as some other kind of attack.
  it("rolls the unarmed strike as made unarmed and the improvised weapon as a weapon attack", async () => {
    const brawler = { feature: { id: "u", name: "Brawler" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", with: "unarmed" } }] } };
    const w = mount(PlayerCombatTab, {
      props: { member, rolls: testRolls(member, { features: [brawler] as never }) },
      global: { directives: { "roll-mode": rollMode }, stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, DamageRiderPicker: true, UnarmedDamageLabel: true, PlayerRollModeControl: true } },
    });
    const attacks = w.findAll("button").filter((b) => b.text().includes("Attack"));
    await attacks[0].trigger("click");
    await attacks[1].trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls.map((c) => c[0].label)).toEqual(["Unarmed Strike · Attack", "Improvised Weapon · Attack"]);
    expect(promptRoll.mock.calls[0][0].modes).toEqual(["advantage"]);
    expect(promptRoll.mock.calls[1][0].modes).toEqual([]);
  });

  it("a poisoned character's Hide check carries the disadvantage too", async () => {
    // PHB 2014 "Poisoned": disadvantage on ability checks. Bug caught: Hide rolled from the sheet's Stealth number alone.
    const w = mountBeast([], poisoned);
    await w.findAllComponents({ name: "AppButton" }).find((c) => c.text().includes("Hide"))!.trigger("click");
    await flushPromises();
    expect(promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage"]);
  });

  // 2024 Exhaustion is on the answer once: a beast attack adds -2 per level, not -2 per level twice.
  it("counts the 2024 Exhaustion penalty once on an attack", async () => {
    const tired = { ...member, ruleset: "2024", conditions: [{ name: "Exhaustion", level: 1 }] } as unknown as PartyMember;
    const wildshapeMonster = { id: "w1", name: "Wolf", stat_block: { actions: [bite] } } as unknown as PlayerVisibleMonster;
    const w = mount(PlayerCombatTab, {
      props: { member: tired, rolls: testRolls(tired, { ruleset: "2024" }), wildshapeMonster },
      global: { directives: { "roll-mode": rollMode }, stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, DamageRiderPicker: true, UnarmedDamageLabel: true, PlayerRollModeControl: true } },
    });
    await clickAttack(w as unknown as ReturnType<typeof mountBeast>);
    expect(promptRoll.mock.calls[0][0].modifier).toBe(2);
  });
});

describe("PlayerCombatTab hiding", () => {
  beforeEach(() => {
    promptRoll.mockReset();
    updateMember.mockReset();
    updateMember.mockResolvedValue(undefined);
  });

  const stealth = (total: number) => ({ total, modifier: 2, label: "Hide", breakdown: [{ val: total - 2, dropped: false }], isCrit: false });
  const hideButton = (w: ReturnType<typeof mountBeast>) => w.findAllComponents({ name: "AppButton" }).find((c) => c.props("tooltip") === "Take the Hide action")!;
  const rules2024 = { ...member, ruleset: "2024" } as unknown as PartyMember;
  const hidden = { ...member, ruleset: "2024", conditions: [{ name: "Hidden" }] } as unknown as PartyMember;

  it("marks the character Hidden on a 15 under the 2024 rules (DC 15)", async () => {
    // PHB 2024 "Hide": a Dexterity (Stealth) check of DC 15 hides you.
    promptRoll.mockResolvedValue(stealth(15));
    const w = mountBeast([], rules2024);
    await hideButton(w).trigger("click");
    await flushPromises();
    // Bug caught: the total kept only in a local ref, so the DM's map, the AI table and a search never read it.
    expect(updateMember).toHaveBeenCalledWith({ id: "m1", update: { conditions: [{ name: "Hidden", stealth: 15 }] } });
  });

  it("shows the total the Hidden condition carries, from the condition and not from a local note", () => {
    const withTotal = { ...member, ruleset: "2024", conditions: [{ name: "Hidden", stealth: 19 }] } as unknown as PartyMember;
    expect(mountBeast([], withTotal).text()).toContain("Stealth 19");
  });

  it("does not mark Hidden on a 14", async () => {
    promptRoll.mockResolvedValue(stealth(14));
    await hideButton(mountBeast([], rules2024)).trigger("click");
    await flushPromises();
    expect(updateMember).not.toHaveBeenCalled();
  });

  it("does not mark Hidden when the physical-dice prompt is cancelled", async () => {
    promptRoll.mockResolvedValue(null);
    await hideButton(mountBeast([], rules2024)).trigger("click");
    await flushPromises();
    expect(updateMember).not.toHaveBeenCalled();
  });

  it("shows a hidden character as Hidden with no Hide button", () => {
    const w = mountBeast([], hidden);
    expect(w.text()).toContain("Hidden");
    expect(w.findAllComponents({ name: "AppButton" }).filter((c) => c.props("tooltip") === "Take the Hide action")).toHaveLength(0);
  });

  it("an attack gives away a hidden character's position", async () => {
    // PHB 2024 "Hide": the condition ends when you make an attack roll.
    promptRoll.mockResolvedValue({ total: 15, modifier: 4, label: "x", breakdown: [{ val: 11, dropped: false }], isCrit: false });
    const w = mountBeast(
      [entry("Bite", { kind: "attack", attack: { delivery: "melee", bonus: 4, hit: [{ dice: "2d6+2", type: "piercing" }] }, source: "parsed" })],
      hidden,
    );
    await w.findAll("button").find((b) => b.text().includes("Attack"))?.trigger("click");
    await flushPromises();
    expect(updateMember).toHaveBeenCalledWith({ id: "m1", update: { conditions: [] } });
  });
});

describe("PlayerCombatTab features", () => {
  it("builds the character's feature graph once and hands it to the children, which no longer build their own", () => {
    useCharacterFeatures.mockClear();
    const w = mount(PlayerCombatTab, {
      props: { member, rolls: testRolls(member) },
      global: {
        directives: { "roll-mode": rollMode },
        stubs: { PlayerLoadout: true, PlayerCustomAttacks: true, FeatureActionsCard: true, DamageRiderPicker: true, UnarmedDamageLabel: true, PlayerRollModeControl: true },
      },
    });
    expect(useCharacterFeatures).toHaveBeenCalledTimes(1);
    expect(w.findComponent(FeatureActionsCard).props("features")).toBe(sharedFeatures);
    expect(w.findComponent(UnarmedDamageLabel).props("martialArtsDie")).toBe("d8");
  });
});
