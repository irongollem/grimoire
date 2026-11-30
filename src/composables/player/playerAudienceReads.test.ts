import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const as = vi.hoisted(() => ({ memberId: null as string | null }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "camp-1" }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ playingAsMemberId: as.memberId }) }));

const { usePlayerDiscoveries } = await import("@/composables/encounters/useDiscoveredMonsters");
const { usePlayerDeities } = await import("@/composables/deities/useDeities");
const { usePlayerCraftingRecipes } = await import("@/composables/crafting/useCrafting");

function run<T>(setup: () => T): T {
  let out!: T;
  mount(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  return out;
}

type Read = () => { data: { value: unknown } };
const READS: [string, Read][] = [
  ["get_player_discoveries", () => usePlayerDiscoveries()],
  ["get_player_deities", () => usePlayerDeities()],
  ["get_player_recipes", () => usePlayerCraftingRecipes()],
];

describe("player reads that answer for a character", () => {
  beforeEach(() => {
    fake.reset();
    as.memberId = "pm-played";
  });

  // Bug caught: a screen read the base table, which a DM reads whole, so a DM playing a character saw every row (or,
  // behind a client-side test, none). The read must name the played character so the server answers for them.
  for (const [rpc, read] of READS) {
    it(`${rpc} names the character a DM plays, and returns what the server answered as it came`, async () => {
      fake.onRpc(rpc, () => [{ id: "row-1" }, { id: "row-2" }]);
      const q = run(read);
      await flushPromises();
      expect(fake.calls.filter((c) => c.target === rpc).map((c) => c.payload)).toEqual([
        { p_campaign_id: "camp-1", p_play_as_member_id: "pm-played" },
      ]);
      expect((q.data.value as { id: string }[]).map((r) => r.id)).toEqual(["row-1", "row-2"]);
    });
  }

  it("a player's own read names no character, so the server reads as their seat", async () => {
    as.memberId = null;
    fake.onRpc("get_player_deities", () => []);
    run(() => usePlayerDeities());
    await flushPromises();
    // No character is left out of the call, which is how the server reads as the caller's own seat.
    const payload = fake.calls.find((c) => c.target === "get_player_deities")?.payload as Record<string, unknown>;
    expect(payload).toEqual({ p_campaign_id: "camp-1" });
    expect(payload.p_play_as_member_id).toBeUndefined();
  });
});
