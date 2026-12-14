// A test run leaves no trace (#1437): every write the runner can reach does nothing, and the same write lands anywhere else.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h as render } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

const { fake, live } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  const { ref } = await import("vue");
  return {
    fake: createSupabaseFake(),
    live: ref<{ encounter_id: string; started_at: string | null; session_id: string | null } | null>(null),
  };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: async () => ({ id: "u1" }) }));
vi.mock("@/composables/encounters/useEncounterLive", () => ({ liveState: live }));
vi.mock("@/lib/dice/diceAudio", () => ({
  getDiceAudioEnabled: () => false,
  setDiceAudioEnabled: vi.fn(),
  getDiceMode: () => "tool",
  setDiceModePref: vi.fn(),
  playDiceRollSound: vi.fn(),
}));

import { provideTestRun } from "./provideTestRun";
import { useAutoDiscoverMonsters } from "./useDiscoveredMonsters";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useSpendFeatureSpellSlot } from "@/composables/features/useSpendFeatureSpellSlot";
import { useRemoveInventoryItem, useUpdateInventoryItem } from "@/composables/items/usePartyInventory";
import { useAssertLocationState } from "@/composables/locations/useLocationState";
import { useMapDoors } from "@/composables/locations/useMapDoors";
import { useMapMemory } from "@/composables/locations/useMapMemory";
import {
  useCastCharacterSpell, useEndActiveEffect, useParty, usePutSpellEffect, useResource, useSetSpellSlotUsed, useUpdatePartyMember,
} from "@/composables/party/useParty";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useEncounterRunStore } from "@/stores/encounterRun";

const TEST_RUN_ROW = { encounter_id: "enc1", started_at: "2026-01-01T00:00:00Z", session_id: null };

let queryClient: QueryClient;

/** The hook called the way the runner calls it: from a component below the one that provides the test run. */
function underRunner<T>(use: () => T): { api: T; unmount: () => void } {
  let api!: T;
  const Child = defineComponent({
    setup() {
      api = use();
      return () => null;
    },
  });
  const wrapper = mount(
    defineComponent({
      setup() {
        provideTestRun("enc1");
        return () => render(Child);
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return { api, unmount: () => wrapper.unmount() };
}

const writes = () => fake.calls.filter((c) => c.op !== "select");

const WRITES: [string, () => () => Promise<unknown>][] = [
  ["a sheet edit", () => { const m = useUpdatePartyMember(); return () => m.mutateAsync({ id: "m1", update: { current_hp: 1 } }); }],
  ["a spell slot pip", () => { const m = useSetSpellSlotUsed(); return () => m.mutateAsync({ partyMemberId: "m1", pool: "spellcasting", level: 1, used: 1 }); }],
  ["a resource use", () => { const m = useResource(); return () => m.mutateAsync({ partyMemberId: "m1", key: "rage", by: 1, max: 3, rest: "long" }); }],
  ["a cast", () => { const m = useCastCharacterSpell(); return () => m.mutateAsync({ partyMemberId: "m1", slotLevel: 1, pool: "spellcasting" }); }],
  ["a spell put on someone", () => { const m = usePutSpellEffect(); return () => m.mutateAsync({ casterId: "m1", spellId: "s", targetId: "m2" }); }],
  ["an effect ended", () => { const m = useEndActiveEffect(); return () => m.mutateAsync({ memberId: "m1", effectId: "e" }); }],
  ["a feature's slot spend", () => { const m = useSpendFeatureSpellSlot(); return () => m.mutateAsync({ partyMemberId: "m1", slotLevel: 1, pool: "spellcasting" }); }],
  ["an inventory change", () => { const m = useUpdateInventoryItem(); return () => m.mutateAsync({ id: "i1", update: { quantity: 1 } }); }],
  ["an inventory removal", () => { const m = useRemoveInventoryItem(); return () => m.mutateAsync("i1"); }],
  ["a bestiary discovery", () => { const m = useAutoDiscoverMonsters(); return () => m.mutateAsync({ monsters: [{ id: "mon", is_shared: false }], audience: { audience: "members", audience_members: ["m1"] } }); }],
  ["a room's state", () => { const m = useAssertLocationState(); return () => m.mutateAsync({ location_id: "p1", fact: "explored", value: true }); }],
  ["fog lifted on the map", () => { const m = useMapMemory(() => "c1", () => "p1"); return () => m.remember(["1,1"]); }],
  ["a door opened", () => { const m = useMapDoors(() => "c1", () => "p1"); return () => m.setDoor("d1", true); }],
  ["a flavour line in chat", () => { const m = useCampaignMessages(); return () => m.sendFlavorMessage("boo"); }],
  ["a system line in chat", () => { const m = useCampaignMessages(); return () => m.sendSystemMessage("boo", "DM"); }],
  ["a roll in chat", () => { const m = useCampaignMessages(); return () => m.sendRoll({ label: "Hit", total: 4, breakdown: [], modifier: 0, isCrit: false, isFumble: false } as never); }],
  ["a thrown weapon dropped in chat", () => { const m = useCampaignMessages(); return () => m.sendItemDrop("Dagger", null, 1, null, { thrown: true }); }],
  ["a DM's next-roll ruling taken off the sheet", () => {
    const { promptRoll } = usePromptedRoll();
    return () => promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", oneShots: [{ mode: "advantage", reason: "r", claim: { member: "m1", effect: "e1" } }] });
  }],
];

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  fake.reset();
  fake.seed("party_members", [{ id: "m1", campaign_id: "c1", name: "Aria", current_hp: 20, temp_hp: 0 }]);
  fake.seed("party_inventory", [{ id: "i1", campaign_id: "c1", quantity: 2 }]);
  for (const rpc of ["set_spell_slot_used", "use_resource", "spend_feature_spell_slot", "take_next_roll_effects", "set_map_door"]) fake.onRpc(rpc, () => []);
  fake.onRpc("remember_map_cells", () => "1,1");
  useCampaignStore().activeCampaignId = "c1";
  useAuthStore().user = { id: "u1" } as never;
  live.value = null;
});

describe("the runner's writes in a test run (#1437)", () => {
  it.each(WRITES)("%s is not saved", async (_name, use) => {
    live.value = TEST_RUN_ROW;
    const { api } = underRunner(use);
    await flushPromises();
    await api();
    await flushPromises();
    expect(writes()).toEqual([]);
  });

  // The positive control: without it a case above could pass because the hook never writes at all.
  it.each(WRITES)("%s is saved in a shared fight", async (_name, use) => {
    live.value = { ...TEST_RUN_ROW, session_id: "s1" };
    const { api } = underRunner(use);
    await flushPromises();
    await api().catch(() => {});
    await flushPromises();
    expect(writes().length).toBeGreaterThan(0);
  });
});

describe("which fight is a test run", () => {
  it.each([
    ["the AI table's fight (no session, never started by `start`) writes", { ...TEST_RUN_ROW, started_at: null }, 1],
    ["another encounter's test run left in the live row does not silence this one", { ...TEST_RUN_ROW, encounter_id: "other" }, 1],
    ["a fight whose row is not read yet writes", null, 1],
    ["this encounter's test run does not", TEST_RUN_ROW, 0],
  ])("%s", async (_name, row, count) => {
    live.value = row;
    const { api } = underRunner(usePutSpellEffect);
    await api.mutateAsync({ casterId: "m1", spellId: "s", targetId: "m2" }).catch(() => {});
    expect(writes()).toHaveLength(count);
  });
});

describe("what the runner reads in a test run", () => {
  const rehearsed = {
    instance_id: "a", type: "player", party_member_id: "m1", hp: 3, temp_hp: 2, conditions: [],
    death_saves: { successes: 0, failures: 0 },
  } as unknown as RunCombatant;

  // Bug caught: the untouched sheet's 20 HP drawn over the 3 the rehearsal has the hero at.
  it.each([
    ["the fight's hit points in a test run", TEST_RUN_ROW, 3],
    ["the sheet's in a shared fight", { ...TEST_RUN_ROW, session_id: "s1" }, 20],
  ])("a character reads %s", async (_name, row, hp) => {
    live.value = row;
    useEncounterRunStore().combatants = [rehearsed];
    const { api } = underRunner(() => useParty());
    await flushPromises();
    expect((api.data.value as PartyMember[])[0]!.current_hp).toBe(hp);
  });

  // Bug caught: a rehearsed door or lifted fog still on screen when the real fight is opened.
  it.each([
    ["drops", TEST_RUN_ROW, true],
    ["keeps", { ...TEST_RUN_ROW, session_id: "s1" }, false],
  ])("leaving %s the map's cached doors and fog", (_name, row, invalidated) => {
    live.value = row;
    queryClient.setQueryData(["map-doors", "c1", "p1"], []);
    queryClient.setQueryData(["map-memory", "c1", "p1"], "");
    underRunner(() => null).unmount();
    expect(queryClient.getQueryState(["map-doors", "c1", "p1"])!.isInvalidated).toBe(invalidated);
    expect(queryClient.getQueryState(["map-memory", "c1", "p1"])!.isInvalidated).toBe(invalidated);
  });
});
