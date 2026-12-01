import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@tanstack/vue-query", async (orig) => ({
  ...(await orig<typeof import("@tanstack/vue-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (o: { mutationFn: (p: unknown) => Promise<unknown> }) => ({ mutateAsync: o.mutationFn }),
}));

import { useAddNpcInventoryItem } from "./useNpcInventory";

const flame = (base: string | null) => ({ item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: base });
const add = (base: string | null) => useAddNpcInventoryItem().mutateAsync({ npc_id: "n1", name: "Flame Tongue", quantity: 1, notes: null, ...flame(base) });

describe("adding to an NPC's inventory (#1359)", () => {
  beforeEach(() => {
    fake.reset();
    fake.seed("npc_inventory", [
      { id: "long", campaign_id: "c1", npc_id: "n1", name: "Flame Tongue", quantity: 1, ...flame("srd_longsword") },
      { id: "great", campaign_id: "c1", npc_id: "n1", name: "Flame Tongue", quantity: 1, ...flame("srd_greatsword") },
    ]);
  });

  // Bug caught: the stack looked up by the whole reference string in the item column (matching nothing, so every add made a
  // new row), or by entry alone (a greatsword folded into the longsword stack).
  it("joins the stack of the same entry on the same base, and no other", async () => {
    await add("srd_greatsword");
    expect(fake.rows("npc_inventory").map((r) => [r.id, r.quantity])).toEqual([["long", 1], ["great", 2]]);
  });

  // Bug caught: a base the NPC does not hold yet merged into another base's stack.
  it("starts a row of its own for a base the NPC does not hold", async () => {
    fake.reset();
    fake.seed("npc_inventory", [{ id: "long", campaign_id: "c1", npc_id: "n1", name: "Flame Tongue", quantity: 1, ...flame("srd_longsword") }]);
    await add("srd_greatsword");
    expect(fake.rows("npc_inventory")).toHaveLength(2);
    expect(fake.rows("npc_inventory")[0].quantity).toBe(1);
  });
});
