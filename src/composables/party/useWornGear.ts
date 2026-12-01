import { computed } from "vue";
import { createSharedComposable } from "@vueuse/core";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { inventoryItemRef } from "@/lib/itemRef";
import { wornGearByMember, type WornGear } from "@/rules/armorClass";

/**
 * What every character in the campaign has on, resolved to items. The gear half of Armour Class, and what the paper doll
 * and the rolls read: it asks for no features, so a screen that needs only the gear (or only one character's features,
 * `useMemberArmorClass`) adds no campaign-wide read.
 *
 * Runs in both DM and player contexts, and reads only the equipped ids (#972, never the catalogue). The DM reads those ids
 * directly (owner policy, library ids included); a player resolves them in the gated projection (base items RLS is
 * owner-only since 20260711000014), with library ids read by id. Equipped gear is *held*, so no edition or book filter
 * applies (#961). Shared, so a page of rows scans the inventory once.
 */
function useWornGearImpl() {
  const { data: inventory, isSuccess: inventoryLoaded } = usePartyInventory();
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  const refs = computed(() => (inventory.value ?? []).map(inventoryItemRef));
  const { items: dmItems, isLoading: dmLoading, isError: dmFailed } = useStoredItemRefs(() => (auth.isDM ? refs.value : []));
  const { data: projection } = usePlayerItemProjection(() => ({ enabled: !auth.isDM }));
  const { items: playerItems, isLoading: playerLoading, isError: playerFailed } = useStoredItemRefs(() => (auth.isDM ? [] : refs.value), projection);
  const mergedItems = computed(() => (auth.isDM ? dmItems.value : playerItems.value));

  const gearByMember = computed(() => wornGearByMember(inventory.value ?? [], mergedItems.value));

  /** Currently resolved worn gear for the paper doll; empty when none is available for the member. */
  function wornGearFor(memberId: string): WornGear[] {
    return gearByMember.value[memberId] ?? [];
  }

  /**
   * True once the gear is known. Until then every character reads as wearing nothing, and a failed item read leaves it unknown.
   * With no campaign there is no party inventory to read (a character built before joining a table), so there is nothing to wait for.
   */
  const isReady = computed(
    () =>
      campaign.activeCampaignId === null ||
      (inventoryLoaded.value && !dmLoading.value && !playerLoading.value && !dmFailed.value && !playerFailed.value && (auth.isDM || projection.value !== undefined)),
  );

  // The rows and the items they resolve to, for the one read that weighs the pack (`useCarryBurden`).
  return { gearByMember, wornGearFor, isReady, inventory, items: mergedItems };
}

export const useWornGear = createSharedComposable(useWornGearImpl);
