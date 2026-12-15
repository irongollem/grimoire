import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useCharacterRolls } from "./useCharacterRolls";
import { useFightEffectsStore } from "@/stores/fightEffects";
import { liveState } from "@/composables/encounters/useEncounterLive";
import type { EncounterState, RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import { setExhaustionLevel } from "@/rules/conditions";
import { jackByMode } from "@/test/jackOfAllTrades";
import { scoreGear } from "@/test/wornScoreGear";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/rules/useOptionalRules", async () => (await import("@/test/optionalRulesFake")).optionalRulesOffFake());
const h = vi.hoisted(() => ({
  promptRoll: vi.fn(),
  updateMember: vi.fn(),
  toastError: vi.fn(),
  /** What the sheet shows while the class rows load, and what they settle to. */
  jack: "none" as "none" | "any_check" | "skill_check",
  settledJack: "none" as "none" | "any_check" | "skill_check",
  /** What the character wears, by member id (`useArmorClass().wornGearFor`). */
  gear: [] as unknown[],
  /** Whether a Wild Shape form is worn. */
  shaped: false,
  /** Whether the grants have landed: `settled()` flips it, as the class rows arriving would. */
  landed: false,
  /** Features a test adds on top of Jack of All Trades, as the sheet's other rows grant them. */
  extra: [] as unknown[],
}));

const gearReady = ref(true);
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => h.gear, isReady: gearReady }) }));

vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: h.promptRoll }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: h.updateMember }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: h.toastError, fromError: (_e: unknown, msg: string) => msg }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({
  useJackOfAllTrades: () => ({
    jack: { get value() { return jackByMode(h.jack); } },
    // What the answers read: the loading stand-in until `settled()` runs, then what the rows settled to.
    features: { get value() { return [...jackByMode(h.landed ? h.settledJack : h.jack).features, ...h.extra]; } },
    level: { value: 3 },
    settled: () => { h.landed = true; return Promise.resolve(); },
  }),
}));
vi.mock("@/composables/party/useWildshapeForm", () => ({
  useWildshapeForm: () => ({ activeWildshape: { get value() { return h.shaped ? { beast_name: "Wolf", beast_dex: 16 } : null; } }, beastMonster: ref(null) }),
}));
vi.mock("@/composables/encounters/useEncounterLive", async () => {
  const { ref: vueRef } = await import("vue");
  return { liveState: vueRef(null) };
});
// The roll-mode pick is cleared on unmount; there is no component here.
vi.mock("vue", async (orig) => ({ ...(await orig<typeof import("vue")>()), onBeforeUnmount: () => {} }));

// DEX 14 (+2) and Alert-style initiative_bonus 5: an initiative of +7.
const member = { id: "pm-1", class_choices: {}, dex: 14, initiative_bonus: 5, conditions: [] } as unknown as PartyMember;

function encounterWith(combatants: Partial<RunCombatant>[]) {
  liveState.value = { combatants_live: combatants, current_round: 1 } as unknown as EncounterState;
}

function rolled(total: number) {
  h.promptRoll.mockResolvedValue({ total, label: "Initiative", modifier: 7, breakdown: [{ val: total - 7, dropped: false }] });
}

beforeEach(() => {
  vi.clearAllMocks();
  liveState.value = null;
  h.updateMember.mockResolvedValue(undefined);
  h.jack = "none";
  h.settledJack = "none";
  h.landed = false;
  h.extra = [];
});

// A roll reads what the fight's events do to the character from a store, which a test of the roll holds empty.
beforeEach(() => {
  setActivePinia(createPinia());
});

describe("rollAbility", () => {
  const bard = { ...member, proficiency_bonus: 4 } as unknown as PartyMember;

  it("a 2014 Bard's plain ability check adds half proficiency", async () => {
    // PHB 2014 "Bard": Jack of All Trades, half proficiency (4 -> +2) on any check without proficiency.
    h.jack = "any_check";
    h.settledJack = "any_check";
    rolled(12);
    await useCharacterRolls(() => bard).rollAbility("dex", "Dexterity", 2);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(4);
  });

  it("a 2024 Bard's plain ability check gets nothing", async () => {
    // SRD 5.2 "Bard": Jack of All Trades applies to skill checks only.
    h.jack = "skill_check";
    h.settledJack = "skill_check";
    rolled(12);
    await useCharacterRolls(() => bard).rollAbility("dex", "Dexterity", 2);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(2);
  });

  it("waits for the class rows rather than roll a Bard's check short while they load", async () => {
    // #1147 review: the sheet still reads "none", but the rows settle to a 2014 Bard; PB 4 -> +2.
    h.jack = "none";
    h.settledJack = "any_check";
    rolled(12);
    await useCharacterRolls(() => bard).rollAbility("dex", "Dexterity", 2);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(4);
  });

  it("names the check's total for the ability table only when Jack of All Trades adds to it", () => {
    h.jack = "any_check";
    expect(useCharacterRolls(() => bard).abilityCheckExtras.value.dex).toEqual({ amount: 2, dice: [], sources: ["Jack of All Trades"] });
    h.jack = "skill_check";
    expect(useCharacterRolls(() => bard).abilityCheckExtras.value).toEqual({});
  });
});

describe("rollInitiative with Jack of All Trades", () => {
  it("waits for the class rows, so a 2014 Bard's initiative is not rolled short", async () => {
    // PHB 2014: initiative is a Dexterity check. DEX +2, initiative_bonus 5, half of PB 3 is 1.
    h.settledJack = "any_check";
    rolled(18);
    await useCharacterRolls(() => ({ ...member, proficiency_bonus: 3 })).rollInitiative();
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(8);
  });
});

describe("rollInitiative", () => {
  it("rolls d20 + DEX mod + initiative_bonus and posts it to chat", async () => {
    rolled(18);
    await useCharacterRolls(() => member).rollInitiative();
    const args = h.promptRoll.mock.calls[0][0];
    expect(args.modifier).toBe(7);
    expect(args.silent).toBeFalsy();
  });

  it("a Wild Shaped character rolls the form's DEX (beast_dex 16 is +3), not their own +2", async () => {
    // PHB 2014 Wild Shape: the beast's game statistics replace the druid's, DEX included. 3 + initiative_bonus 5 = 8.
    rolled(10);
    const shaped = { ...member, wildshape_state: { beast_dex: 16 } } as unknown as PartyMember;
    h.shaped = true;
    await useCharacterRolls(() => shaped).rollInitiative();
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(8);
    h.shaped = false;
  });

  it("Poisoned rolls it with disadvantage, as a DEX check", async () => {
    // SRD 5.2 "Poisoned": disadvantage on attack rolls and ability checks; initiative is a DEX check.
    rolled(10);
    const poisoned = { ...member, conditions: [{ name: "Poisoned" }] } as unknown as PartyMember;
    await useCharacterRolls(() => poisoned).rollInitiative();
    expect(h.promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage"]);
  });

  it("takes the 2024 Exhaustion penalty, as every d20 Test does", async () => {
    // SRD 5.2 "Exhaustion": each level takes 2 from every d20 Test. Level 2 on +7 leaves +3.
    rolled(10);
    const tired = { ...member, conditions: setExhaustionLevel([], 2) } as unknown as PartyMember;
    await useCharacterRolls(() => tired).rollInitiative();
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(3);
  });

  it("sends the total to the running encounter when the character has no initiative there yet", async () => {
    rolled(18);
    encounterWith([{ party_member_id: "pm-1", initiative: null }]);
    await useCharacterRolls(() => member).rollInitiative();
    expect(h.updateMember).toHaveBeenCalledWith({ id: "pm-1", update: { current_initiative: 18 } });
  });

  // SRD 5.2 "Surprise": disadvantage on the Initiative roll, and only on the one the fight is waiting for (#1437).
  it.each([
    ["the fight still waits for it", null, ["disadvantage"]],
    ["it already has one", 4, []],
  ])("rolls a surprised hero's initiative by whether %s", async (_when, initiative, modes) => {
    rolled(10);
    encounterWith([{ party_member_id: "pm-1", initiative, surprised: true }]);
    await useCharacterRolls(() => member).rollInitiative();
    expect(h.promptRoll.mock.calls[0][0].modes).toEqual(modes);
  });

  it("leaves an initiative already in the fight alone, so a second roll cannot reorder it", async () => {
    rolled(18);
    encounterWith([{ party_member_id: "pm-1", initiative: 4 }]);
    await useCharacterRolls(() => member).rollInitiative();
    expect(h.updateMember).not.toHaveBeenCalled();
  });

  it("writes nothing when the character is not in the encounter", async () => {
    rolled(18);
    encounterWith([{ party_member_id: "someone-else", initiative: null }]);
    await useCharacterRolls(() => member).rollInitiative();
    expect(h.updateMember).not.toHaveBeenCalled();
  });

  it("writes nothing, and reports nothing, when the physical-dice prompt is cancelled", async () => {
    h.promptRoll.mockResolvedValue(null);
    encounterWith([{ party_member_id: "pm-1", initiative: null }]);
    await useCharacterRolls(() => member).rollInitiative();
    expect(h.updateMember).not.toHaveBeenCalled();
    expect(h.toastError).not.toHaveBeenCalled();
  });

  it("toasts when the encounter write fails", async () => {
    rolled(18);
    encounterWith([{ party_member_id: "pm-1", initiative: null }]);
    h.updateMember.mockRejectedValue(new Error("denied"));
    await useCharacterRolls(() => member).rollInitiative();
    expect(h.toastError).toHaveBeenCalled();
  });
});

// DMG 2014 ch. 7 "Ring of Protection": +1 to AC and saving throws while worn and attuned. The ring is data on the item
// (`mechanics.passive`), the engine counts it once, and the sheet shows the number it rolls.
describe("useCharacterRolls saving throws and worn items", () => {
  const wis12 = { id: "pm-2", str: 10, dex: 10, con: 10, int: 10, wis: 12, cha: 10, proficiency_bonus: 2, saving_throw_proficiencies: ["wis"], conditions: [], class_choices: {} } as unknown as PartyMember;
  const ring = (attuned: boolean, identified = true) => ({
    slot: "ring",
    attuned,
    equipped: true,
    identified,
    item: {
      id: "ring-1",
      name: "Ring of Protection",
      item_type: "ring",
      armor: null,
      mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } }] },
    },
  });

  // Bug caught: the sheet's Constitution save and every skill read the stored column, so an attuned Amulet of Health left a Con 10 save at +0 instead of +4.
  it("the saves and the scores in effect use what an attuned Amulet of Health sets", () => {
    h.gear = [scoreGear("Amulet of Health", "con", 19, true)];
    const r = useCharacterRolls(() => wis12);
    expect(r.effectiveScores.value.con).toBe(19);
    expect(r.saves.value?.con.bonus).toBe(4);
    h.gear = [scoreGear("Amulet of Health", "con", 19, false)];
    expect(useCharacterRolls(() => wis12).saves.value?.con.bonus).toBe(0);
  });

  beforeEach(() => {
    h.gear = [];
    h.shaped = false;
    rolled(12);
  });

  it("shows a worn, attuned Ring of Protection on every save, and nothing for one that is not attuned", () => {
    // Wisdom 12 is +1, proficient +2: 3. With the ring: 4. Strength 10, not proficient: 0, with the ring 1.
    // Bug caught: the ring's bonus missing from the shown save (or kept when the ring is not attuned).
    h.gear = [ring(true)];
    const withRing = useCharacterRolls(() => wis12).saves.value;
    expect(withRing?.wis.bonus).toBe(4);
    expect(withRing?.str.bonus).toBe(1);
    h.gear = [ring(false)];
    expect(useCharacterRolls(() => wis12).saves.value?.wis.bonus).toBe(3);
  });

  it("rolls the save for exactly the number it shows: the ring counts once", async () => {
    // Bug caught: the shown number (which holds the ring) handed to the roll as its base while the engine adds the ring again, a +2.
    h.gear = [ring(true)];
    const sheet = useCharacterRolls(() => wis12);
    const shown = sheet.saves.value?.wis.bonus ?? Number.NaN;
    await sheet.rollSave("wis", "Wisdom", shown);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(shown);
    expect(shown).toBe(4);
  });

  it("gives an unidentified ring no bonus: the carrier does not know what it is", () => {
    // Bug caught: an unidentified item's magic counting before it is identified.
    h.gear = [ring(true, false)];
    expect(useCharacterRolls(() => wis12).saves.value?.wis.bonus).toBe(3);
  });

  it("rolls a Stealth check at disadvantage in armour that says so, and a Perception check straight", () => {
    // PHB 2014 "Chain Mail": Stealth disadvantage. Bug caught: the check built its own creature and never saw the worn gear.
    h.gear = [{ slot: "body", attuned: false, equipped: true, identified: true, item: { id: "cm", name: "Chain Mail", item_type: "armor", mechanics: {}, armor: { kind: "body", category: "heavy", base: 16, dex: "none", stealth_disadvantage: true } } }];
    const { rolls } = useCharacterRolls(() => wis12);
    expect(rolls.check("dex", "stealth").mode).toBe("disadvantage");
    expect(rolls.check("wis", "perception").mode).toBe("normal");
  });

  // Bug caught: initiative rolled on the character alone, so a worn item's bonus never reached it.
  it("adds a worn item's initiative bonus to the roll", async () => {
    const charm = { ...ring(true), item: { ...ring(true).item, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 2 }] }] } } };
    await useCharacterRolls(() => member).rollInitiative();
    h.gear = [charm];
    await useCharacterRolls(() => member).rollInitiative();
    const [bare, worn] = h.promptRoll.mock.calls.map((c) => c[0].modifier as number);
    expect(worn).toBe(bare + 2);
  });

  // Bug caught: a save rolled before the inventory lands, so the ring is missed.
  it("waits for the worn gear before it rolls", async () => {
    gearReady.value = false;
    const pending = useCharacterRolls(() => wis12).rollSave("wis", "Wisdom", 3);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.promptRoll).not.toHaveBeenCalled();
    gearReady.value = true;
    await pending;
    expect(h.promptRoll).toHaveBeenCalled();
  });

  it("adds nothing while a Wild Shape form is worn: the form wears no ring", () => {
    h.gear = [ring(true)];
    h.shaped = true;
    expect(useCharacterRolls(() => wis12).saves.value?.wis.bonus).toBe(3);
  });
});

describe("useCharacterRolls: every d20 asks the engine", () => {
  const sheet = { ...member, id: "pm-3", str: 10, con: 10, proficiency_bonus: 4, saving_throw_proficiencies: [] } as unknown as PartyMember;
  const fear = (mode: "advantage" | "disadvantage") => ({
    feature: { id: "f", name: "Brave" },
    mechanics: { passive: [{ kind: "d20_mode", mode, test: { roll: "save" } }] },
  });

  beforeEach(() => {
    h.gear = [];
    h.shaped = false;
    rolled(12);
  });

  it("a poisoned character's ability check rolls with the disadvantage Poisoned gives, as an undecided mode", async () => {
    // PHB 2014 "Poisoned". Bug caught: the check never asked the engine about the character's conditions.
    const poisoned = { ...sheet, conditions: [{ name: "Poisoned" }] } as unknown as PartyMember;
    await useCharacterRolls(() => poisoned).rollAbility("str", "Strength", 0);
    expect(h.promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage"]);
    expect(h.promptRoll.mock.calls[0][0].reasons).toContain("Disadvantage: Poisoned");
  });

  it("a poisoned character's attack answer carries the disadvantage, and a healthy one's does not", () => {
    // Bug caught: attack answers ignoring conditions (the prop pair they replace).
    const poisoned = { ...sheet, conditions: [{ name: "Poisoned" }] } as unknown as PartyMember;
    expect(useCharacterRolls(() => poisoned).rolls.attack({ delivery: "melee", with: "weapon" }).mode).toBe("disadvantage");
    expect(useCharacterRolls(() => sheet).rolls.attack({ delivery: "melee", with: "weapon" }).mode).toBe("normal");
  });

  it("a feature's advantage on a save reaches the prompt's modes", async () => {
    // Bug caught: saves rolled from a bare bonus, so a feature's advantage (and Poisoned alike) never reached promptRoll.
    h.extra = [fear("advantage")];
    await useCharacterRolls(() => sheet).rollSave("wis", "Wisdom", 3);
    expect(h.promptRoll.mock.calls[0][0].modes).toEqual(["advantage"]);
  });

  it("an advantage source, a disadvantage source and the player's own advantage all reach the prompt undecided", async () => {
    // 5e: any advantage with any disadvantage is straight. Bug caught: the player's pick folded into a decided mode.
    h.extra = [fear("advantage"), { ...fear("disadvantage"), feature: { id: "g", name: "Cursed" } }];
    await useCharacterRolls(() => sheet).rollSave("wis", "Wisdom", 3, "advantage");
    const { modes } = h.promptRoll.mock.calls[0][0];
    expect([...modes].sort()).toEqual(["advantage", "advantage", "disadvantage"]);
  });

  it("2024 Exhaustion is counted once on a check, with Jack of All Trades counted once", async () => {
    // SRD 5.2: Exhaustion 2 is -4 on every d20 Test. 2014 Jack at PB 4 is +2. STR 10 is +0: -2 in all.
    // Bug caught: either added by the caller as well as by the answer.
    h.settledJack = "any_check";
    const tired = { ...sheet, conditions: setExhaustionLevel([], 2) } as unknown as PartyMember;
    await useCharacterRolls(() => tired).rollAbility("str", "Strength", 0);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(-2);
  });

  it("asks the grants to settle before a save is rolled", async () => {
    // Bug caught: a save rolled without waiting, so features that land afterwards are missing from a total the chat keeps.
    await useCharacterRolls(() => sheet).rollSave("wis", "Wisdom", 0);
    expect(h.landed).toBe(true);
  });

  it("waits for the grants before initiative: a 2014 Bard's Jack of All Trades is in it", async () => {
    // Bug caught: initiative scored on the stand-in. DEX 14 is +2, PB 4 gives Jack +2.
    h.settledJack = "any_check";
    const bard = { ...sheet, initiative_bonus: 0 } as unknown as PartyMember;
    await useCharacterRolls(() => bard).rollInitiative();
    expect(h.landed).toBe(true);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(4);
  });

  it("waits for the granted features: a save is not scored on the stand-in while they load", async () => {
    // Bug caught: the answer read before `settled()` runs, so a feature that lands afterwards is missing from a roll the chat keeps.
    h.settledJack = "any_check";
    h.jack = "none";
    const bard = { ...sheet, saving_throw_proficiencies: [] } as unknown as PartyMember;
    await useCharacterRolls(() => bard).rollAbility("str", "Strength", 0);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(2);
  });
});

describe("what the fight's events do to the character", () => {
  const gas = { id: "gas:0", label: "Poison gas", shown: true, effects: [{ kind: "d20_mode", test: { roll: "save" }, mode: "disadvantage" }] } as never;

  // The player's own phone is the one place that learns of the effect, from the store the fight's projection fills: their saves are
  // rolled at disadvantage with it, and only for the character it is on.
  it("fails if a character's save ignores the effect held for them, or takes one held for another", () => {
    useFightEffectsStore().set({ "pm-1": [gas] });
    expect(useCharacterRolls(() => member).rolls.save("con").mode).toBe("disadvantage");
    expect(useCharacterRolls(() => ({ ...member, id: "pm-2" })).rolls.save("con").mode).toBe("normal");
    useFightEffectsStore().clear();
    expect(useCharacterRolls(() => member).rolls.save("con").mode).toBe("normal");
  });
});
