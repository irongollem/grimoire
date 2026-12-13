// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { RunCombatant } from "@/types/encounter.types";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    liveState: ref<{ encounter_id: string; is_running: boolean } | null>(null),
    online: ref<string[]>([]),
    members: ref([{ user_id: "u1", role: "player", party_member_id: "pm-1" }]),
    party: ref<{ id: string; ai_speaks?: boolean; ai_stands_in?: boolean }[]>([]),
  };
});
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: h.members }) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({
  useCampaignPresence: () => ({ synced: { value: true }, isOnline: (id: string) => h.online.value.includes(id) }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: h.party }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({ liveState: h.liveState }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: [] } }) }));

import RunnerRollStatus from "./RunnerRollStatus.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";

const hero = (initiative: number | null): RunCombatant => ({
  instance_id: "p", type: "player", party_member_id: "pm-1", name: "Mira", faction_id: "f", initiative, hp: 10, max_hp: 10,
  ac: "12", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
});

describe("RunnerRollStatus after round 1 has begun", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useEncounterRunStore();
    store.encounterId = "enc1";
    store.round = 2;
    h.liveState.value = { encounter_id: "enc1", is_running: true };
    h.online.value = ["u1"];
    h.party.value = [{ id: "pm-1" }];
  });

  // #1437: round 1 starts without the players' rolls, so the runner still has to say who is out.
  it("still says a hero with no initiative is awaited", () => {
    expect(mount(RunnerRollStatus, { props: { combatant: hero(null) } }).text()).toBe("Waiting for roll");
  });

  // #1437: "Waiting for roll" for a player who is not there, whose hero the app rolls for.
  it.each([
    ["whose player is offline", () => (h.online.value = [])],
    ["the AI stands in for", () => (h.party.value = [{ id: "pm-1", ai_speaks: true, ai_stands_in: true }])],
    ["nobody is seated on", () => (h.members.value = [])],
  ])("waits for no roll from a hero %s", (_name, arrange) => {
    const seated = h.members.value;
    arrange();
    expect(mount(RunnerRollStatus, { props: { combatant: hero(null) } }).text()).toBe("");
    h.members.value = seated;
  });

  // #1437: the "Rolled 12" chip went with the lobby; a set value is in the INIT field.
  it("says nothing about a hero who has rolled, or in a fight no player can see", () => {
    expect(mount(RunnerRollStatus, { props: { combatant: hero(12) } }).text()).toBe("");
    h.liveState.value = null;
    expect(mount(RunnerRollStatus, { props: { combatant: hero(null) } }).text()).toBe("");
  });
});
