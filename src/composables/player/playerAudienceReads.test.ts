import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const as = vi.hoisted(() => ({ memberId: null as string | null, isDM: true }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "camp-1" }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: as.isDM }) }));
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
    as.isDM = true;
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

  // Bug caught: a DM reading one druid's sheet (no play-as) read discoveries and deity hints as nobody, so the sheet
  // lost what that druid knows. A sheet names its own character, and that beats the character the DM plays.
  it("a sheet's own character is named, ahead of the one the DM plays", async () => {
    fake.onRpc("get_player_discoveries", () => []);
    fake.onRpc("get_player_deities", () => []);
    as.memberId = null;
    run(() => usePlayerDiscoveries(() => "pm-sheet"));
    run(() => usePlayerDeities(undefined, () => "pm-sheet"));
    await flushPromises();
    for (const rpc of ["get_player_discoveries", "get_player_deities"]) {
      expect(fake.calls.find((c) => c.target === rpc)?.payload).toEqual({ p_campaign_id: "camp-1", p_play_as_member_id: "pm-sheet" });
    }
  });

  // Bug caught: a player opening their own sheet named their character too, and the server refuses a non-DM who names
  // one (reader_of, 42501), so their Wild Shape forms and deity hints failed to load.
  it("a player's own sheet names no character, so the server reads them as their seat", async () => {
    fake.onRpc("get_player_discoveries", () => []);
    fake.onRpc("get_player_deities", () => []);
    as.memberId = null;
    as.isDM = false;
    run(() => usePlayerDiscoveries(() => "pm-own"));
    run(() => usePlayerDeities(undefined, () => "pm-own"));
    await flushPromises();
    for (const rpc of ["get_player_discoveries", "get_player_deities"]) {
      // Named by nobody: the argument is left out and the database defaults it to null (#1328).
      expect(fake.calls.find((c) => c.target === rpc)?.payload as Record<string, unknown>).toEqual({ p_campaign_id: "camp-1" });
    }
  });
});
