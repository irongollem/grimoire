import { computed, effectScope, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { PartyMember } from "@/types/party.types";

const beast = ref<{ stat_block: { str: number; dex: number; con: number; speed: string } } | null>(null);
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({
  usePlayerMonstersByIds: () => ({
    data: computed(() => new Map(beast.value ? [["wolf", beast.value]] : [])),
  }),
}));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: { value: jackByMode("none") }, settledJack: () => Promise.resolve(jackByMode("none")) }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useMemberArmorClass: () => ({ ac: { value: 15 } }) }));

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
    ...over,
  } as unknown as PartyMember;
}

function vitals(m: PartyMember) {
  return effectScope().run(() => useMemberVitals(() => m))!;
}

describe("useMemberVitals", () => {
  it("reads the character's own numbers when not Wild Shaped", () => {
    beast.value = null;
    const v = vitals(character({ dex: 14 }));
    expect(v.armorClass.value).toBe(15);
    expect(v.initiative.value).toBe(3);
    expect(v.speed.value).toBe(30);
    expect(v.passivePerception.value).toBe(10);
    expect(v.hp.value).toMatchObject({ current: 20, max: 40, temp: 5, pct: 50, textClass: "text-ink-caution" });
  });

  it("takes the form's AC, walking speed, hit points and DEX while Wild Shaped", () => {
    beast.value = { stat_block: { str: 12, dex: 10, con: 11, speed: "40 ft." } };
    const v = vitals(
      character({
        dex: 8,
        wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 16 },
      } as Partial<PartyMember>),
    );
    expect(v.armorClass.value).toBe("13");
    expect(v.speed.value).toBe(40);
    expect(v.initiative.value).toBe(4);
    expect(v.hp.value).toMatchObject({ current: 9, max: 11 });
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
      ["a character with no maximum reads as an empty bar", { current_hp: 0, max_hp: 0, temp_hp: 5 }, 0],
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
      expect(vitals(character({ current_hp: 0, max_hp: 0, temp_hp: 5 })).hp.value.tempPct).toBe(0);
    });
  });
});
