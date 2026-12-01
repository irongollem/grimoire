import { thrownDropOf } from "@/rules/fight/pcAttacks/gear";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useUpdateInventoryItem, useRemoveInventoryItem } from "@/composables/items/usePartyInventory";
import { consumeOneFromStack } from "@/composables/encounters/useAmmoConsumption";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";

/**
 * Throwing a thrown weapon (javelin, dagger, handaxe, spear) at range: the
 * physical weapon leaves the hand, so one is dropped onto the ground as a
 * recoverable `item_drop` in campaign chat (reusing the existing drop/grab
 * flow — no new routes), and the equipped stack is decremented. Throwing the
 * last one removes the row entirely (you are out of that weapon).
 *
 * Shared by the player's own combat tab and the DM encounter runner so a throw
 * behaves identically whoever clicks it.
 */
export function useThrownWeapon() {
  const { sendItemDrop } = useCampaignMessages();
  const { reportChatFailure } = useChatSendFailure();
  const updateInventoryItem = useUpdateInventoryItem();
  const removeInventoryItem = useRemoveInventoryItem();

  async function throwWeapon(inv: PartyInventoryItem, item: Item | null, senderName?: string) {
    // Land one on the ground — a normal recoverable chat drop anyone can grab.
    // Post first, consume after: a failed post must not use up the weapon.
    // Handled here because both callers fire and forget.
    // What lies on the ground is worked out by the shared rules (`thrownDropOf`, the one the server uses for an ally): the resolved
    // reference, not the raw column (a library-sourced weapon keeps its catalogue link in `library_item_id`).
    const drop = thrownDropOf(inv, item);
    try {
      await sendItemDrop(drop.name, drop.itemRef, 1, drop.rarity, {
        senderName,
        imageUrl: drop.imageUrl,
        description: drop.description,
        isContainer: false,
        quality: drop.quality,
        thrown: true,
        isIdentified: drop.identified,
        attunedMemberId: drop.attunedMemberId,
      });
    } catch (e) {
      reportChatFailure(e, "drop the thrown weapon to the chat");
      return;
    }
    // Remove it from the wielder's equipped stack.
    consumeOneFromStack(inv, { updateInventoryItem, removeInventoryItem });
  }

  return { throwWeapon };
}
