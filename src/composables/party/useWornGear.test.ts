import { effectScope, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ campaignId: "c1" as string | null, inventoryLoaded: true, itemsFailed: false }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: true }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: h.campaignId }) }));
vi.mock("@/composables/items/usePartyInventory", () => ({ usePartyInventory: () => ({ data: ref([]), isSuccess: ref(h.inventoryLoaded) }) }));
vi.mock("@/composables/items/useItems", () => ({ usePlayerItemProjection: () => ({ data: ref(undefined) }) }));
vi.mock("@/composables/items/useStoredItemRefs", () => ({
  useStoredItemRefs: () => ({ items: ref([]), isLoading: ref(false), isError: ref(h.itemsFailed) }),
}));
// Not shared between tests: each reads the state it sets.
vi.mock("@vueuse/core", async (orig) => ({ ...(await orig<object>()), createSharedComposable: <T,>(make: T) => make }));

import { useWornGear } from "./useWornGear";

const ready = (): boolean => effectScope().run(() => useWornGear())!.isReady.value;

beforeEach(() => {
  h.campaignId = "c1";
  h.inventoryLoaded = true;
  h.itemsFailed = false;
});

// Hit point writes wait on this flag, so both ways of getting it wrong cost something real.
describe("useWornGear().isReady", () => {
  // Bug: the inventory query is switched off with no campaign, so a character built before joining a table never became
  // ready: no maximum on its card, and every heal and hit refused.
  it("is ready with no campaign, where no inventory is ever read", () => {
    h.campaignId = null;
    h.inventoryLoaded = false;
    expect(ready()).toBe(true);
  });

  it("waits for a campaign's inventory", () => {
    h.inventoryLoaded = false;
    expect(ready()).toBe(false);
  });

  // Bug: a failed item read is not "loading", so the gear read as known with the item that raises the maximum missing.
  it("is not ready when an item read failed", () => {
    h.itemsFailed = true;
    expect(ready()).toBe(false);
  });
});
