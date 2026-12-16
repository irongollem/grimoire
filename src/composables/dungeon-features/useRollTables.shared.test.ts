import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { defineComponent, h } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCampaignRollTables } from "./useRollTables";

const mocks = vi.hoisted(() => ({
  isPlayer: false,
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
  getCurrentUser: () => ({ id: "u1" }),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isPlayer: mocks.isPlayer }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/campaign/campaignLibraryScope", () => ({
  campaignScopeFilter: () => "campaign_id.eq.c1",
  ownerKnownFor: () => true,
}));
vi.mock("@/composables/library/useEnabledSources", () => ({ useLibrarySourceSlugs: () => ({}) }));

const row = (name: string) => ({ id: name, name, dice: "1d4", entries: [], name_patterns: null });

async function read() {
  let result!: ReturnType<typeof useCampaignRollTables>;
  mount(
    defineComponent({
      setup() {
        result = useCampaignRollTables();
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  await flushPromises();
  return result;
}

/** The DM's direct read: `select().order().or().overrideTypes()`. */
function directRead(rows: unknown[]) {
  const builder = {
    select: () => builder,
    order: () => builder,
    or: () => builder,
    overrideTypes: () => Promise.resolve({ data: rows, error: null }),
  };
  mocks.from.mockReturnValue(builder);
}

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.from.mockReset();
});

describe("useCampaignRollTables (#1449)", () => {
  // Bug caught: a player sent to the direct `roll_tables` read, which RLS answers with nothing.
  it("reads a player's tables through the RPC and never from roll_tables", async () => {
    mocks.isPlayer = true;
    mocks.rpc.mockResolvedValue({ data: [row("Street names")], error: null });
    directRead([]);
    const tables = await read();
    expect(mocks.rpc).toHaveBeenCalledWith("get_player_roll_tables", { p_campaign_id: "c1" });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(tables.data.value?.map((t) => t.name)).toEqual(["Street names"]);
  });

  // Bug caught: the DM given the player's allowlisted rows, without notes or links.
  it("reads the DM's own rows and never calls the player RPC", async () => {
    mocks.isPlayer = false;
    directRead([row("Villains")]);
    const tables = await read();
    expect(mocks.from).toHaveBeenCalledWith("roll_tables");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(tables.data.value?.map((t) => t.name)).toEqual(["Villains"]);
  });

  // Bug caught: a refused or failed read shown to a player as "nothing shared".
  it("reports an RPC error to a player", async () => {
    mocks.isPlayer = true;
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("Not authorized") });
    const tables = await read();
    expect(tables.isError.value).toBe(true);
  });
});
