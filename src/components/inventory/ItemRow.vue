<template>
  <div class="flex items-center gap-2 px-3 py-2.5 border-b border-border last:border-0 hover:bg-muted/10 transition-colors group select-none">
    <div class="drag-handle shrink-0 -ml-0.5 flex items-center justify-center h-9 w-8 cursor-grab active:cursor-grabbing touch-none rounded">
      <IconDrag class="h-4 w-4 text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors" />
    </div>
    <div class="flex-1 min-w-0">
      <button
        type="button"
        class="text-body text-foreground line-clamp-2 sm:line-clamp-1 break-words text-left hover:text-primary transition-colors w-full"
        @click="$emit('open-detail', item)"
      >{{ item.name }}<span v-if="item.is_attuned" class="ml-1 text-label text-primary/70" title="Attuned">✦</span><QualityBadge :quality="item.quality" size="sm" class="ml-1.5 align-middle" /></button>
      <p v-if="item.notes" class="text-caption text-muted-foreground italic truncate">{{ tiptapToPlainText(item.notes) }}</p>
      <p v-if="unitWeight > 0" class="sm:hidden text-label text-muted-foreground/60">
        {{ fmtW(unitWeight) }}<template v-if="item.quantity > 1"> ({{ fmtW(totalWeight) }})</template> lb.
      </p>
      <p v-if="showCarrier && item.carried_by" class="text-label text-muted-foreground/60">
        {{ carrierName(item.carried_by) }}
      </p>
    </div>

    <!-- Written contents indicator -->
    <IconDocument
      v-if="hasContent"
      class="h-3.5 w-3.5 shrink-0 text-muted-foreground/50"
      title="Has written contents"
    />

    <!-- Weight -->
    <span
      v-if="unitWeight > 0"
      class="hidden sm:inline text-label text-muted-foreground/50 shrink-0 whitespace-nowrap"
    >{{ fmtW(unitWeight) }}<span v-if="item.quantity > 1"> ({{ fmtW(totalWeight) }})</span> lb.</span>

    <!-- Qty -->
    <div class="flex items-center gap-1 shrink-0">
      <AppButton
        variant="outline"
        fill="muted"
        size="icon-2xs"
        icon-size="xs"
        class="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 max-md:h-11 max-md:w-11"
        :icon="IconMinus"
        :disabled="item.quantity <= 1"
        @click="$emit('adjust-qty', item, -1)"
      />
      <span class="text-label-lg font-semibold text-foreground min-w-4 text-center">{{ item.quantity }}</span>
      <AppButton
        variant="outline"
        fill="muted"
        size="icon-2xs"
        icon-size="xs"
        class="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 max-md:h-11 max-md:w-11"
        :icon="IconAdd"
        @click="$emit('adjust-qty', item, 1)"
      />
    </div>

    <!-- Inline actions: only where there is a hover and room. Phones and touch screens get the overflow menu. -->
    <div class="hidden [@media(hover:hover)]:sm:flex items-center gap-2 shrink-0">
      <!-- Drop to chat; the DM has "Give to…" beside the row's menu instead (#1437 t7) -->
      <AppButton
        v-if="!loot"
        variant="ghost"
        fill="tone"
        tone="caution"
        size="icon-xs"
        tooltip="Drop to chat"
        class="[@media(hover:hover)]:opacity-0 group-hover:opacity-100"
        :icon="IconArrowUp"
        icon-size="xs"
        @click="$emit('drop-to-chat', item)"
      />

      <!-- Split stack — always rendered for consistent row width -->
      <AppButton
        variant="ghost"
        fill="tone"
        tone="info"
        size="icon-xs"
        tooltip="Split stack"
        :disabled="item.quantity <= 1"
        :class="item.quantity > 1 ? '[@media(hover:hover)]:opacity-0 group-hover:opacity-100' : 'invisible'"
        :icon="IconScissors"
        icon-size="xs"
        @click="$emit('split-stack', item)"
      />

      <!-- List for sale -->
      <AppButton
        v-if="sellable"
        variant="ghost"
        fill="tone"
        tone="info"
        size="icon-xs"
        tooltip="List for sale"
        class="[@media(hover:hover)]:opacity-0 group-hover:opacity-100"
        :icon="IconShop"
        icon-size="xs"
        @click="$emit('sell-item', item)"
      />

      <!-- Remove -->
      <AppButton
        variant="ghost"
        fill="tone"
        tone="danger"
        size="icon-xs"
        tooltip="Remove"
        class="[@media(hover:hover)]:opacity-0 group-hover:opacity-100"
        :icon="IconDelete"
        icon-size="xs"
        @click="$emit('remove', item.id)"
      />
    </div>

    <!-- The menu shows at every width: where the actions above are inline it holds what they cannot (moving, the container switch). -->
    <div class="shrink-0 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100">
      <ItemRowMenu
        :item="item"
        :sellable="sellable"
        :move-targets="moveTargets"
        :inline-actions="true"
        :can-hold-items="canHoldItems"
        :give-targets="giveTargets"
        @drop-to-chat="$emit('drop-to-chat', item)"
        @split-stack="$emit('split-stack', item)"
        @sell-item="$emit('sell-item', item)"
        @remove="$emit('remove', item.id)"
        @move="(location, containerId) => $emit('move', item, location, containerId)"
        @give="(to, qty) => $emit('give', item, to, qty)"
        @toggle-container="$emit('use-as-container', item)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import QualityBadge from "@/components/inventory/QualityBadge.vue";
import { computed } from "vue";
import { IconAdd, IconArrowUp, IconDelete, IconDocument, IconDrag, IconMinus, IconScissors, IconShop } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import ItemRowMenu, { type GiveTarget, type MoveTarget } from "./ItemRowMenu.vue";
import { useRowLoot } from "./rowLoot";
import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import type { InventoryLocation, PartyInventoryItem } from "@/types/inventory.types";
import type { PartyMember } from "@/types/party.types";

const props = defineProps<{
  item: PartyInventoryItem;
  allContainers: PartyInventoryItem[];
  showCarrier?: boolean;
  partyMembers?: PartyMember[];
  sellable?: boolean;
  weightPerUnit?: number;
  /** The item this row carries is a written document. The parent holds the resolved items. */
  hasContent?: boolean;
  /** The item can hold things (a bag, a chest): its menu offers to use it as a container. */
  canHoldItems?: boolean;
  /** Other party members the row's menu can hand it to. */
  giveTargets?: GiveTarget[];
}>();

defineEmits<{
  'adjust-qty': [item: PartyInventoryItem, delta: number];
  'remove': [id: string];
  'drop-to-chat': [item: PartyInventoryItem];
  'open-detail': [item: PartyInventoryItem];
  'sell-item': [item: PartyInventoryItem];
  'split-stack': [item: PartyInventoryItem];
  'move': [item: PartyInventoryItem, location: InventoryLocation | 'stash', containerId: string | null];
  'use-as-container': [item: PartyInventoryItem];
  'give': [item: PartyInventoryItem, toMemberId: string, quantity: number | null];
}>();

const loot = useRowLoot(() => props.item);

function fmtW(v: number): string {
  const r = Math.round(v * 10) / 10;
  return r % 1 === 0 ? String(r) : r.toFixed(1);
}

const unitWeight = computed(() => props.weightPerUnit ?? 0);
const totalWeight = computed(() => unitWeight.value * props.item.quantity);

/** Where this row can go: every place but the one it is already in, and never into itself. */
const moveTargets = computed((): MoveTarget[] => {
  const { location, container_id, carried_by, id } = props.item;
  const inStash = carried_by === null;
  const targets: MoveTarget[] = [
    { key: "backpack", label: "Backpack", location: "backpack", containerId: null },
    { key: "belt", label: "Belt", location: "belt", containerId: null },
    ...props.allContainers
      .filter((c) => c.id !== id)
      .map((c): MoveTarget => ({ key: c.id, label: c.name, location: "container", containerId: c.id })),
    { key: "stored", label: "Stored elsewhere", location: "stored", containerId: null },
    { key: "stash", label: "Party stash", location: "stash", containerId: null },
  ];
  return targets.filter((t) => {
    if (t.location === "stash") return !inStash;
    if (inStash) return true;
    if (t.location === "container") return !(location === "container" && container_id === t.containerId);
    return t.location !== location;
  });
});

function carrierName(id: string) {
  return props.partyMembers?.find(m => m.id === id)?.name ?? null;
}
</script>
