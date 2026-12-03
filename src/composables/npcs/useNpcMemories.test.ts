import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const mocks = vi.hoisted(() => ({ touch: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/composables/notes/useDmNote", () => ({ recordDmNoteTouch: mocks.touch }));

const stores = vi.hoisted(() => ({
  ui: { playingAs: false, playingAsMemberId: null as string | null },
  auth: { linkedPartyMemberId: "pm-1" as string | null, user: { id: "u-1" } },
  campaign: { activeCampaignId: "c-1" as string | null },
}));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => stores.ui }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => stores.auth }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => stores.campaign }));

import { useCreateNpcMemory, useMyNpcMemories, useNpcMemories, useNpcMemorySummary } from "./useNpcMemories";

function run<T>(use: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let result!: T;
  const Host = defineComponent({
    setup() {
      result = use();
      return () => null;
    },
  });
  mount(Host, { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
  return { client, result: () => result };
}

const rpcArgs = () => fake.calls.filter((c) => c.kind === "rpc").map((c) => c.payload);

describe("npc memories", () => {
  beforeEach(() => {
    fake.reset();
    mocks.touch.mockReset();
    stores.ui.playingAs = false;
    stores.ui.playingAsMemberId = null;
    stores.auth.linkedPartyMemberId = "pm-1";
  });

  it("reads one NPC's memories oldest first, and no other NPC's", async () => {
    fake.seed("npc_memories", [
      { id: "late", npc_id: "npc-1", kind: "event", created_at: "2026-02-01" },
      { id: "early", npc_id: "npc-1", kind: "event", created_at: "2026-01-01" },
      { id: "other", npc_id: "npc-2", kind: "event", created_at: "2026-01-01" },
    ]);
    const { result } = run(() => useNpcMemories("npc-1"));
    await flushPromises();
    expect(result().data.value?.map((m) => m.id)).toEqual(["early", "late"]);
  });

  // Bug caught: the summary row (kind 'summary') listed as a memory, where `NpcMemory.kind` cannot hold it.
  it("leaves the summary out of the memory list and reads it separately, this NPC's only", async () => {
    fake.seed("npc_memories", [
      { id: "m", npc_id: "npc-1", kind: "event", body: "x", created_at: "2026-01-01" },
      { id: "s1", npc_id: "npc-1", kind: "summary", body: "mine", covers_until: "2026-01-01", created_at: "2026-01-02" },
      { id: "s2", npc_id: "npc-2", kind: "summary", body: "theirs", covers_until: "2026-01-01", created_at: "2026-01-02" },
    ]);
    const list = run(() => useNpcMemories("npc-1"));
    const sum = run(() => useNpcMemorySummary("npc-1"));
    await flushPromises();
    expect(list.result().data.value?.map((r) => r.id)).toEqual(["m"]);
    expect(sum.result().data.value?.id).toBe("s1");
  });

  it("reads no summary as null, not as a failure", async () => {
    const sum = run(() => useNpcMemorySummary("npc-1"));
    await flushPromises();
    expect(sum.result().data.value).toBeNull();
    expect(sum.result().error.value).toBeNull();
  });

  it("throws the read error instead of reporting no memories", async () => {
    fake.failNext("npc_memories", { message: "denied" });
    const { result } = run(() => useNpcMemories("npc-1"));
    await flushPromises();
    expect(result().error.value?.message).toBe("denied");
  });

  it("does not fetch without an NPC", async () => {
    run(() => useNpcMemories(null));
    await flushPromises();
    expect(fake.calls).toEqual([]);
  });

  // #1056: the table's columns name the entity a disclosed [secret] lives in, so a player never reads it.
  it("reads a player's memories through the projection for the linked party member, never the table", async () => {
    fake.seed("npc_memories", [{ id: "m-table", npc_id: "npc-1", secret_entity_id: "loc-secret" }]);
    fake.onRpc("get_player_npc_memories", () => [{ id: "m1" }]);
    const { result } = run(() => useMyNpcMemories("npc-1"));
    await flushPromises();
    // A player names no character (the server refuses a non-DM that does): the read is their seat.
    expect(rpcArgs()).toEqual([{ p_npc_id: "npc-1" }]);
    expect((rpcArgs()[0] as Record<string, unknown>).p_play_as_member_id).toBeUndefined();
    expect(fake.calls.some((c) => c.kind === "table")).toBe(false);
    expect(result().data.value).toEqual([{ id: "m1" }]);
  });

  it("throws the player read's error", async () => {
    fake.failNext("get_player_npc_memories", { message: "Not authorized" });
    const { result } = run(() => useMyNpcMemories("npc-1"));
    await flushPromises();
    expect(result().error.value?.message).toBe("Not authorized");
  });

  it("reads as the played character when a DM sits down to play at the table", async () => {
    fake.onRpc("get_player_npc_memories", () => []);
    stores.ui.playingAs = true;
    stores.ui.playingAsMemberId = "pm-9";
    run(() => useMyNpcMemories("npc-1"));
    await flushPromises();
    expect(rpcArgs()).toEqual([{ p_npc_id: "npc-1", p_play_as_member_id: "pm-9" }]);
  });

  it("inserts with the active campaign (the trigger overwrites it), no user_id, and touches the NPC", async () => {
    const { result } = run(() => useCreateNpcMemory());
    const memory = {
      npc_id: "npc-1",
      kind: "promise" as const,
      body: "Will keep the key safe",
      session_id: null,
      party_member_ids: [],
      audience: "members" as const,
      audience_members: ["pm-1"],
    };
    await result().mutateAsync({ memory });
    const [saved] = fake.rows("npc_memories");
    expect(saved).toMatchObject(memory);
    expect(saved).toHaveProperty("campaign_id", "c-1");
    expect(saved).not.toHaveProperty("user_id");
    expect(mocks.touch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "npc", id: "npc-1", campaignId: "c-1", userId: "u-1" }),
    );
  });
});
