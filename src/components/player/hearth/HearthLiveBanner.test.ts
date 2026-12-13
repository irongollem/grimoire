import { shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EncounterState, RunCombatant } from "@/types/encounter.types";
import HearthLiveBanner from "./HearthLiveBanner.vue";

const h = await vi.hoisted(async () => {
  const { shallowRef } = await import("vue");
  return { live: shallowRef<unknown>(null) };
});

vi.mock("@/composables/encounters/useEncounterLive", () => ({ liveState: h.live }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ formatSessionElapsed: () => null }));

const hero = (initiative: number | null) =>
  ({ instance_id: "p-me", type: "player", party_member_id: "me", name: "Me", initiative, faction_id: "players" }) as RunCombatant;

function banner(round: number, initiative: number | null) {
  h.live.value = {
    is_running: true,
    current_round: round,
    active_combatant_index: 0,
    active_combatant_instance_id: "p-me",
    combatants_live: [hero(initiative)],
  } as EncounterState;
  return shallowMount(HearthLiveBanner, { props: { startedAt: null, memberId: "me", number: null, title: null } }).text();
}

beforeEach(() => {
  h.live.value = null;
});

describe("HearthLiveBanner", () => {
  // Bug caught: a hero who joins without initiative is told where they stand instead of being asked to roll.
  it.each([1, 3])("asks a hero with no initiative to roll in round %i", (round) => {
    const text = banner(round, null);
    expect(text).toContain("Roll for initiative");
    expect(text).not.toContain("It's your turn");
  });

  it("says where the hero stands once initiative is in, a roll of 0 included", () => {
    const text = banner(1, 0);
    expect(text).toContain("It's your turn");
    expect(text).not.toContain("Roll for initiative");
  });
});
