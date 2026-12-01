import { describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h } from "vue";
import type { PartyMember, SpellSlotEntry } from "@/types/party.types";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { rpc: (...a: unknown[]) => mocks.rpc(...a) },
  getCurrentUser: () => ({ id: "u1" }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.error, fromError: (e: unknown, m: string) => `${m} ${(e as Error).message}` }) }));

import { useSpellSlotWrite } from "./useSpellSlotWrite";

const spellcasting2: SpellSlotEntry = { level: 2, max: 3, used: 0, pool: "spellcasting", recovery: "long" };
const pact2: SpellSlotEntry = { level: 2, max: 2, used: 0, pool: "pact", recovery: "short" };

function mountWrite(client: QueryClient) {
  let out!: ReturnType<typeof useSpellSlotWrite>;
  const app = createApp(defineComponent({ setup() { out = useSpellSlotWrite(); return () => h("div"); } }));
  app.use(VueQueryPlugin, { queryClient: client });
  app.mount(document.createElement("div"));
  return out;
}

const answer = (slots: SpellSlotEntry[]) => ({ overrideTypes: () => Promise.resolve({ data: slots, error: null }) });

describe("useSpellSlotWrite", () => {
  // A pip written by level alone would mark the Spellcasting slot when the Pact slot of the same level was tapped.
  it("names the pool and the level of the slot that was tapped", async () => {
    mocks.rpc.mockReset().mockReturnValue(answer([spellcasting2, { ...pact2, used: 1 }]));
    const { setSlotUsed } = mountWrite(new QueryClient());
    await setSlotUsed({ id: "m1" }, pact2, 1);
    expect(mocks.rpc).toHaveBeenCalledWith("set_spell_slot_used", { p_member_id: "m1", p_pool: "pact", p_level: 2, p_used: 1 });
  });

  // The pip must move at once, from the answer, not wait for the refetch of the whole roster.
  it("puts the slots the server answers with into the cached party and own-character lists", async () => {
    const client = new QueryClient();
    client.setQueryData(["party", "c1"], [{ id: "m1", spell_slots: [spellcasting2, pact2] }, { id: "m2", spell_slots: [] }] as unknown as PartyMember[]);
    client.setQueryData(["my-characters", "c1", "u1", null], [{ id: "m1", spell_slots: [spellcasting2, pact2] }] as unknown as PartyMember[]);
    const spent = [spellcasting2, { ...pact2, used: 1 }];
    mocks.rpc.mockReset().mockReturnValue(answer(spent));
    await mountWrite(client).setSlotUsed({ id: "m1" }, pact2, 1);
    const party = client.getQueryData<PartyMember[]>(["party", "c1"])!;
    expect(party[0]!.spell_slots).toEqual(spent);
    expect(party[1]!.spell_slots).toEqual([]);
    expect(client.getQueryData<PartyMember[]>(["my-characters", "c1", "u1", null])![0]!.spell_slots).toEqual(spent);
  });

  // `const { data } = ...` alone would make a refused write look like a pip that saved.
  it("reports a refused write instead of swallowing it", async () => {
    mocks.error.mockReset();
    mocks.rpc.mockReset().mockReturnValue({ overrideTypes: () => Promise.resolve({ data: null, error: new Error("Not authorized") }) });
    await mountWrite(new QueryClient()).setSlotUsed({ id: "m1" }, spellcasting2, 1);
    expect(mocks.error).toHaveBeenCalledWith("Couldn't update your spell slots. Not authorized");
  });
});
