import { useQueryClient } from "@tanstack/vue-query";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import type { ItemQuality } from "@/types/inventory.types";

/** The item the DM's "Give to…" menu hands out: a vault entry, or a row from a pack. */
export interface GiveItemDescriptor {
  name: string;
  /** The catalogue reference as `inventoryItemRef(row)` or `item.id` gives it; null for free text. */
  itemRef: string | null;
  rarity: string | null;
  quality?: ItemQuality;
  /** The picture of the item as it truly is. */
  imageUrl: string | null;
  /** The description as it truly is (Tiptap JSON or plain text). */
  description: string | null;
  /** What the table sees while the item is unidentified. */
  mundaneImageUrl?: string | null;
  mundaneDescription?: string | null;
  isContainer: boolean;
  /**
   * Whether the holder knew what it is. Absent for a vault entry: a non-mundane one is handed out
   * unidentified, so the public card must show only its mundane appearance.
   */
  isIdentified?: boolean;
  quantity: number;
  /** The most that can be given of something with no pack row, such as a fight's loot list. */
  cap?: number;
  /** A pack row being handed out: the server consumes it in the same transaction. */
  source?: {
    kind: "party" | "npc";
    id: string;
    /** A party row's carrier, null for the stash: the menu does not offer to give it where it already is. */
    holderId?: string | null;
  };
  senderName?: string;
}

export type GiveTarget =
  | { mode: "free" | "roll" | "stash" }
  | { mode: "hero"; memberId: string };

export function useGiveLoot() {
  const { sendItemDrop } = useCampaignMessages();
  const { reportChatFailure } = useChatSendFailure();
  const queryClient = useQueryClient();

  /** Resolves true when the give happened; a failure is reported and resolves false. */
  async function giveItem(item: GiveItemDescriptor, target: GiveTarget, quantity: number): Promise<boolean> {
    // A non-mundane vault entry arrives unidentified, so the public card must not carry the identified
    // art or description: they would spoil it in the chat payload.
    const hidden = item.isIdentified === undefined ? item.rarity !== "mundane" : !item.isIdentified;
    const imageUrl = hidden ? (item.mundaneImageUrl ?? null) : item.imageUrl;
    const descSource = hidden ? (item.mundaneDescription ?? null) : item.description;
    const description = descSource ? tiptapToPlainText(descSource).slice(0, 200) || null : null;
    try {
      await sendItemDrop(item.name, item.itemRef, quantity, item.rarity, {
        imageUrl,
        description,
        isContainer: item.isContainer,
        quality: item.quality,
        ...(item.isIdentified === undefined ? {} : { isIdentified: item.isIdentified }),
        ...(item.senderName === undefined ? {} : { senderName: item.senderName }),
        mode: target.mode,
        ...(target.mode === "hero" ? { giveTo: target.memberId } : {}),
        ...(item.source ? { source: item.source } : {}),
      });
    } catch (e) {
      reportChatFailure(e, "give the item");
      return false;
    }
    // A give to the stash or one hero posts no line, and a pack row leaves its owner inside the
    // transaction: whatever shows a pack must re-read it.
    if (item.source || target.mode === "stash" || target.mode === "hero") {
      await Promise.all(
        (["party-inventory", "npc-inventory", "items"] as const).map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
    }
    return true;
  }

  return { giveItem };
}
