<template>
  <DashboardWidget
    title="Unidentified"
    tone="caution"
    :count="items.length"
    :empty="!items.length"
    empty-text="No pending items."
  >
    <div class="divide-y divide-border">
      <div v-for="entry in items" :key="entry.inv.id" class="flex items-center gap-3 px-4 py-2.5">
        <div class="min-w-0 flex-1">
          <p class="text-heading-xs font-semibold text-foreground truncate">
            <DashboardName kind="item" :id="entry.itemRef" :name="entry.inv.name" class="text-heading-xs font-semibold text-foreground" />
          </p>
          <p class="text-caption text-muted-foreground italic">
            <DashboardName
              kind="party_member"
              :id="entry.carrier === null ? null : entry.inv.carried_by"
              :name="entry.carrier ?? 'Party stash'"
              class="text-caption font-normal italic text-muted-foreground"
            />
          </p>
        </div>
        <AppButton
          variant="tinted"
          tone="caution"
          emphasis="outline"
          size="xs"
          class="shrink-0 cursor-pointer"
          label="Identify"
          @click="identify(entry.inv.id)"
        />
      </div>
    </div>
  </DashboardWidget>
</template>

<script setup lang="ts">
import { computed } from "vue";
import DashboardName from "@/components/dashboard/DashboardName.vue";
import { inventoryItemRef } from "@/lib/itemRef";
import { useParty } from "@/composables/party/useParty";
import { usePartyInventory, useUpdateInventoryItem } from "@/composables/items/usePartyInventory";
import AppButton from "@/components/common/controls/AppButton.vue";
import DashboardWidget from "../DashboardWidget.vue";

/** Loot the party is carrying that nobody has identified yet — a standing job
 *  for the DM rather than a thing happening at the table. */
const { data: party } = useParty();
const { data: inventory } = usePartyInventory();
const { mutateAsync: updateInventoryItem } = useUpdateInventoryItem();

const items = computed(() => {
  const memberNames = new Map((party.value ?? []).map((m) => [m.id, m.name]));
  return (inventory.value ?? [])
    .filter((i) => i.is_identified === false)
    .map((i) => ({ inv: i, itemRef: inventoryItemRef(i), carrier: i.carried_by ? (memberNames.get(i.carried_by) ?? null) : null }));
});

async function identify(invId: string) {
  await updateInventoryItem({ id: invId, update: { is_identified: true } });
}
</script>
