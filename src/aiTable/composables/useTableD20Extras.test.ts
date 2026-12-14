import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([{ levels: 3 }]) }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: ref({ features: [] }) }) }));

const h = vi.hoisted(() => ({ gear: [] as unknown[], ready: true, shaped: false }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => h.gear, isReady: { get value() { return h.ready; } } }) }));
vi.mock("@/composables/party/useWildshapeForm", () => ({ useWildshapeForm: () => ({ activeWildshape: { get value() { return h.shaped ? { beast_name: "Wolf" } : null; } }, beastMonster: { value: null } }) }));

import { scoreGear } from "@/test/wornScoreGear";
import { saveRollMode } from "@/rules/combat/savingThrow";
import { useTableD20Extras } from "./useTableD20Extras";

const member = { id: "m", proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

describe("useTableD20Extras toggles", () => {
  // Bug caught: the played character's switched-on toggles (Draw In) never reaching the solo table's d20, so a feature that waits on one never applied.
  it("carries the toggles the character has switched on, and none when nothing is on", () => {
    expect(useTableD20Extras(() => ({ ...member, class_choices: { draw_in_active: true } }) as never).value?.toggles).toEqual(["draw_in"]);
    expect(useTableD20Extras(() => ({ ...member, class_choices: {} }) as never).value?.toggles).toEqual([]);
  });
});

describe("useTableD20Extras worn gear", () => {
  const ring = { slot: "ring", attuned: true, equipped: true, identified: true, item: { id: "r", name: "Ring of Protection", item_type: "ring", armor: null, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } }] } } };
  const saveBonus = () => {
    const extras = useTableD20Extras(() => ({ ...member, class_choices: {} }) as never).value!;
    return saveRollMode({ creature: { conditions: [], ...extras }, ability: "wis", ruleset: "2014" }).bonus;
  };

  // DMG 2014 ch. 7 "Ring of Protection". Bug caught: the AI table's fight rolling a save without the played character's ring.
  it("hands the fight's d20 the worn ring, once, and none while a Wild Shape form is worn", () => {
    h.gear = [ring];
    h.shaped = false;
    expect(saveBonus()).toBe(1);
    h.shaped = true;
    expect(saveBonus()).toBe(0);
    h.gear = [];
    h.shaped = false;
    expect(saveBonus()).toBe(0);
  });

  // Bug caught: the solo fight rolling before the inventory lands, so the first save misses the ring.
  it("answers nothing until the gear is known", () => {
    h.ready = false;
    expect(useTableD20Extras(() => ({ ...member, class_choices: {} }) as never).value).toBeNull();
    h.ready = true;
  });
});

describe("useTableD20Extras rulings", () => {
  // Bug caught: a DM's ruling for the next roll left out of the table's d20, so the card never offers it and the attack never knows to claim it.
  it("carries a DM's ruling for the next roll, sourced to its claim", () => {
    const row = { rule_id: "r1", source: "dm", label: null, reason: null, value: null, once_for: "m", effects: [{ kind: "d20_mode", test: { roll: "attack" }, mode: "advantage" }] };
    const rules = useTableD20Extras(() => ({ ...member, class_choices: {}, rule_effects: [row] }) as never).value?.rules;
    expect(rules?.map((r) => r.source.once)).toEqual([{ member: "m", effect: "r1" }]);
  });
});

describe("useTableD20Extras scores", () => {
  // Bug caught: the solo table's d20 read the stored Constitution, so an attuned Amulet of Health changed nothing it rolled.
  it("carries the scores worn gear sets, not the stored ones", () => {
    h.gear = [scoreGear("Amulet of Health", "con", 19, true)];
    h.shaped = false;
    expect(useTableD20Extras(() => ({ ...member, class_choices: {} }) as never).value?.abilityScores?.con).toBe(19);
    h.gear = [];
  });
});
