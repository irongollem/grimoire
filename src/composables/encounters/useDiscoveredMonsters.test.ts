import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c-1" }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({}) }));

import { useAutoDiscoverMonsters, useToggleMonsterDiscovery, useUpdateDiscoveryVisibility } from "./useDiscoveredMonsters";

function mountWith<T>(make: () => T): T {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let value!: T;
  mount(
    defineComponent({
      setup() {
        value = make();
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } },
  );
  return value;
}

const owlbear = { id: "m-1", is_shared: false };

// #1292 PR 6a: a discovery's audience is written as the pair (audience, audience_members), never as a list that
// means "everyone" when it is null. Each test fails if the writer goes back to a bare list or defaults to nobody.
describe("discovery audience writes", () => {
  beforeEach(() => fake.reset());

  it("discovers for the party when no audience is named", async () => {
    const discover = mountWith(() => useToggleMonsterDiscovery());
    await discover.mutateAsync({ monster: owlbear, currentDiscovery: undefined });
    await flushPromises();
    expect(fake.rows("discovered_monsters")).toEqual([
      expect.objectContaining({ campaign_id: "c-1", monster_id: "m-1", audience: "party", audience_members: [] }),
    ]);
  });

  it("discovers for the named members", async () => {
    const discover = mountWith(() => useToggleMonsterDiscovery());
    await discover.mutateAsync({ monster: owlbear, currentDiscovery: undefined, audience: { audience: "members", audience_members: ["pc-1"] } });
    await flushPromises();
    expect(fake.rows("discovered_monsters")).toEqual([
      expect.objectContaining({ audience: "members", audience_members: ["pc-1"] }),
    ]);
  });

  it("rewrites both columns when the audience changes, so a members list never lingers under the party", async () => {
    fake.seed("discovered_monsters", [{ id: "d-1", campaign_id: "c-1", monster_id: "m-1", audience: "members", audience_members: ["pc-1"] }]);
    const update = mountWith(() => useUpdateDiscoveryVisibility());
    await update.mutateAsync({ id: "d-1", audience: { audience: "party", audience_members: [] } });
    await flushPromises();
    expect(fake.rows("discovered_monsters")).toEqual([expect.objectContaining({ id: "d-1", audience: "party", audience_members: [] })]);
  });

  it("auto-discovers for the audience it is given, for the creatures not yet discovered", async () => {
    fake.seed("discovered_monsters", [{ id: "d-0", campaign_id: "c-1", monster_id: "m-9", library_monster_id: null, audience: "party", audience_members: [] }]);
    const auto = mountWith(() => useAutoDiscoverMonsters());
    await auto.mutateAsync({
      monsters: [{ id: "m-9", is_shared: false }, { id: "m-2", is_shared: false }],
      audience: { audience: "members", audience_members: ["pc-1"] },
    });
    await flushPromises();
    const added = fake.rows("discovered_monsters").filter((row) => row.monster_id === "m-2");
    expect(added).toEqual([expect.objectContaining({ audience: "members", audience_members: ["pc-1"] })]);
    expect(fake.rows("discovered_monsters")).toHaveLength(2);
  });
});
