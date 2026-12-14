<template>
  <section class="space-y-3">
    <h3 class="text-heading-sm font-semibold text-foreground">Inventory</h3>

    <!-- Item list -->
    <div v-if="items.length > 0" class="flex flex-col gap-1">
      <div
        v-for="item in items"
        :key="item.id"
        class="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2"
      >
        <span class="flex-1 text-body text-foreground truncate">
          {{ item.quantity > 1 ? `${item.quantity}× ` : "" }}{{ item.name }}
        </span>
        <AppButton
          v-if="inventoryItemRef(item)"
          variant="link"
          size="inline-xs"
          :to="`/vault/${vaultIdOf(item)}`"
          tooltip="View in vault"
          label="Vault"
          class="shrink-0"
        />
        <span v-if="item.notes" class="text-caption text-muted-foreground italic truncate max-w-32">
          {{ item.notes }}
        </span>
        <!-- The server takes the row out of the pack as it gives, so nothing is removed here. -->
        <GiveToMenu
          :item="giveDescriptor(item)"
          :disabled="awaitingDetails(item)"
          variant="ghost"
          size="icon-xs"
          icon-only
        />
        <AppButton
          variant="ghost"
          tone="danger"
          size="icon-xs"
          tooltip="Remove"
          :icon="IconDelete"
          class="shrink-0"
          @click="remove(item)"
        />
      </div>
    </div>

    <p v-else class="text-caption text-muted-foreground italic">No items on this NPC.</p>

    <!-- Add from vault -->
    <div class="flex flex-wrap items-center gap-2">
      <EntityCombobox
        v-model="selectedVaultId"
        :options="vaultItems ?? []"
        placeholder="Search vault items…"
        class="flex-1"
      />
      <AppButton
        variant="primary"
        size="sm"
        :icon="IconAdd"
        icon-size="xs"
        label="Add"
        :disabled="!reference || adding"
        class="shrink-0"
        @click="addFromVault"
      />
      <BasePicker v-if="needsBase" v-model="chosen" :entry-id="entryId" :bases="bases" class="basis-full" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { IconAdd, IconDelete } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";
import type { GiveItemDescriptor } from "@/composables/campaign/useGiveLoot";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { useNpcInventory, useAddNpcInventoryItem, useRemoveNpcInventoryItem } from "@/composables/items/useNpcInventory";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import { useHeldName } from "@/composables/items/useHeldName";
import { entryIdOf, inventoryItemRef, itemRefColumns } from "@/lib/itemRef";
import type { NpcInventoryItem } from "@/types/npc-inventory.types";

/** `npcName` is the players' name for this NPC — an unrevealed alter ego's
 *  cover, never the true name behind it. It is the chat `sender_name` on a
 *  give, so a parent passing `npc.name` raw spoils the disguise. Nullable:
 *  `getNpcDisplayName` is honestly null for a player projection, and the give
 *  then falls back to the DM's own sender name rather than inventing one. */
const props = defineProps<{ npcId: string; npcName?: string | null }>();

const { data: rawItems } = useNpcInventory(props.npcId);
const items = computed(() => rawItems.value ?? []);
const { mutateAsync: addItem } = useAddNpcInventoryItem();
const { mutateAsync: removeItem } = useRemoveNpcInventoryItem();
const { data: vaultItems } = useItemIndex();
// The held items themselves: what the chat card may show turns on their rarity.
const { data: held, isLoading: lookingUp } = useItemsByIds(() => items.value.map(inventoryItemRef));

const selectedVaultId = ref("");
// An entry with bases is added on one of them (#1359).
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(selectedVaultId, () => vaultItems.value);
const heldName = useHeldName(reference);
const adding = ref(false);

async function addFromVault() {
  const vaultItem = vaultItems.value?.find((i) => i.id === entryId.value);
  if (!vaultItem || reference.value === null) return;
  adding.value = true;
  try {
    // The picker offers vault items and shared library content in one list —
    // itemRefColumns routes to whichever column the picked id actually is
    // (#819), rather than cloning library content into the vault first.
    await addItem({ npc_id: props.npcId, ...itemRefColumns(reference.value), name: heldName.value ?? vaultItem.name, quantity: 1, notes: null });
    selectedVaultId.value = "";
  } finally {
    adding.value = false;
  }
}

/** The vault page is the entry's: a held item on a base links to the entry it is made from (#1359). */
function vaultIdOf(item: NpcInventoryItem): string {
  return entryIdOf(inventoryItemRef(item) ?? "");
}

async function remove(item: NpcInventoryItem) {
  await removeItem({ id: item.id, npcId: props.npcId });
}

// Until the item is read its rarity is unknown, and a mundane one would arrive unidentified.
function awaitingDetails(row: NpcInventoryItem): boolean {
  const ref = inventoryItemRef(row);
  return ref !== null && lookingUp.value && !held.value.has(ref);
}

function giveDescriptor(row: NpcInventoryItem): GiveItemDescriptor {
  // `inventoryItemRef`, not `row.item_id`: a library-sourced row keeps its reference in the other column.
  const ref = inventoryItemRef(row);
  const item = ref === null ? undefined : held.value.get(ref);
  return {
    name: row.name,
    itemRef: ref,
    rarity: item?.rarity ?? null,
    imageUrl: item?.image_url ?? null,
    description: item?.description ?? null,
    mundaneImageUrl: item?.mundane_image_url ?? null,
    mundaneDescription: item?.mundane_description ?? null,
    isContainer: item?.tags?.includes("container") ?? false,
    quantity: row.quantity,
    source: { kind: "npc", id: row.id },
    senderName: props.npcName ?? undefined,
  };
}
</script>
