import { computed, effectScope, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartyMember } from "@/types/party.types";

const beast = ref<{ stat_block: { str: number; dex: number; con: number; speed: string } } | null>(null);
vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({
  usePlayerMonstersByIds: () => ({
    data: computed(() => new Map(beast.value ? [["wolf", beast.value]] : [])),
  }),
}));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: { value: jackByMode("none") }, settledJack: () => Promise.resolve(jackByMode("none")) }) }));
// The creature the rolls judge the character by: its conditions and what its features and gear add (here set per test).
const creature = ref<{ conditions: { name: string }[]; features?: unknown[] }>({ conditions: [] });
// The scores in effect: the character's own, with the form's three in place of them while shaped (as `useCharacterD20` has it).
vi.mock("@/composables/party/useCharacterRolls", async () => {
  const { computed, toValue } = await import("vue");
  return {
    useCharacterD20: (member: () => PartyMember) => ({
      rolls: { creature: () => creature.value },
      effectiveScores: computed(() => {
        const m = toValue(member);
        const block = beast.value?.stat_block;
        return m.wildshape_state !== null && block !== undefined ? { ...m, str: block.str, dex: block.dex, con: block.con } : m;
      }),
    }),
  };
});
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useMemberArmorClass: () => ({ ac: { value: 15 } }) }));

vi.mock("@/composables/party/usePassiveScores", () => ({ useMemberPassives: () => ({ passive: () => 10 }) }));

import { useMemberVitals } from "./useMemberVitals";
import { jackByMode } from "@/test/jackOfAllTrades";

function character(over: Partial<PartyMember> = {}): PartyMember {
  return {
    id: "pm",
    dex: 10,
    str: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
    initiative_bonus: 1,
    speed: 30,
    current_hp: 20,
    max_hp: 40,
    temp_hp: 5,
    wildshape_state: null,
    skill_proficiencies: {},
    proficiency_bonus: 2,
    origin_grants: { species: null, background: null },
    ...over,
  } as unknown as PartyMember;
}

function vitals(m: PartyMember) {
  return effectScope().run(() => useMemberVitals(() => m))!;
}

describe("useMemberVitals", () => {
  beforeEach(() => {
    creature.value = { conditions: [] };
  });

  it("reads the character's own numbers when not Wild Shaped", () => {
    beast.value = null;
    const v = vitals(character({ dex: 14 }));
    expect(v.armorClass.value).toBe(15);
    expect(v.initiative.value).toBe(3);
    expect(v.speed.value.walkFeet).toBe(30);
    expect(v.passivePerception.value).toBe(10);
    expect(v.hp.value).toMatchObject({ current: 20, max: 40, temp: 5, pct: 50, textClass: "text-ink-caution" });
  });

  it("takes the form's AC, walking speed, hit points and DEX while Wild Shaped", () => {
    beast.value = { stat_block: { str: 12, dex: 16, con: 11, speed: "40 ft." } };
    const v = vitals(
      character({
        dex: 8,
        wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 16 },
      } as Partial<PartyMember>),
    );
    expect(v.armorClass.value).toBe("13");
    expect(v.speed.value.walkFeet).toBe(40);
    expect(v.initiative.value).toBe(4);
    expect(v.hp.value).toMatchObject({ current: 9, max: 11 });
  });

  // Bug: the vitals printed the stored number, so a Grappled character read as walking and a species' fly speed never showed.
  it("speed is the rules' answer: conditions stop it, the species adds its other movements", () => {
    beast.value = null;
    const aarakocra = character({ origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null }, background: null } } as Partial<PartyMember>);
    expect(vitals(aarakocra).speed.value).toMatchObject({ walkFeet: 30, others: "fly 50 ft", text: "30 ft, fly 50 ft" });
    creature.value = { conditions: [{ name: "Grappled" }] };
    expect(vitals(aarakocra).speed.value).toMatchObject({ walkFeet: 0, text: "0 ft, fly 0 ft", tip: "0 ft, fly 0 ft (Grappled)" });
  });

  // Bug: a shaped character kept its own species' fly speed and its sheet's walk next to the beast's.
  it("a Wild Shape form's speeds replace the character's, species movements included", () => {
    beast.value = { stat_block: { str: 12, dex: 10, con: 11, speed: "40 ft." } };
    const aarakocra = character({
      origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null }, background: null },
      wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 16 },
    } as Partial<PartyMember>);
    expect(vitals(aarakocra).speed.value).toMatchObject({ walkFeet: 40, others: null });
  });

  // Bug: a form whose block has not loaded fell back to the character's own walk.
  it("says nothing while a shaped character's form is unread, never the character's own walk", () => {
    beast.value = null;
    const shaped = character({ wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 16 } } as Partial<PartyMember>);
    expect(vitals(shaped).speed.value).toMatchObject({ walkFeet: null, text: "\u2014" });
  });

  it("keeps the character's hit points in a 2024 form with no beast hp", () => {
    beast.value = { stat_block: { str: 12, dex: 12, con: 12, speed: "30 ft." } };
    const v = vitals(
      character({
        wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: null, beast_max_hp: null, beast_image_url: null },
      } as Partial<PartyMember>),
    );
    expect(v.hp.value).toMatchObject({ current: 20, max: 40 });
  });

  describe("the hit point bar", () => {
    it.each([
      ["below zero reads as an empty bar", { current_hp: -3, max_hp: 40, temp_hp: 0 }, 0],
      ["above the maximum reads as a full bar", { current_hp: 55, max_hp: 40, temp_hp: 0 }, 100],
      ["a character at 0 hit points reads as an empty bar", { current_hp: 0, max_hp: 40, temp_hp: 5 }, 0],
    ])("%s", (_label, hp, pct) => {
      beast.value = null;
      expect(vitals(character(hp)).hp.value.pct).toBe(pct);
    });

    it("draws temporary hit points after the real ones, and only in the room that is left", () => {
      beast.value = null;
      // 30 of 40 is 75%; 20 temporary would be 50% of the bar, but only 25% remains.
      expect(vitals(character({ current_hp: 30, max_hp: 40, temp_hp: 20 })).hp.value.tempPct).toBe(25);
      // With room to spare it is simply its share of the maximum: 4 of 40.
      expect(vitals(character({ current_hp: 20, max_hp: 40, temp_hp: 4 })).hp.value.tempPct).toBe(10);
      expect(vitals(character({ current_hp: 0, max_hp: 40, temp_hp: 5 })).hp.value.tempPct).toBe(12.5);
    });
  });
});
