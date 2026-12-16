<template>
  <div class="flex w-fit items-center gap-1">
    <!-- The DM's "Give to…" (#1437 t7) sits beside the trigger, not inside the menu: its panel would count as a click outside and shut this one. -->
    <div v-if="loot" class="pointer-coarse:[&_button]:min-w-11">
      <GiveToMenu :item="loot" variant="ghost" size="icon-xs" icon-only />
    </div>
    <div ref="triggerRef" class="flex w-fit">
      <AppButton
        variant="ghost"
        size="icon-xs"
        :class="ICON_TOUCH_TARGET"
        :icon="IconMore"
        icon-size="xs"
        :aria-label="`More actions for ${item.name}`"
        aria-haspopup="dialog"
        :aria-expanded="open"
        @click="open = !open"
      />
    </div>
  </div>

  <!-- Teleported: the inventory cards clip overflow, which would cut the menu off. -->
  <Teleport to="body">
    <div
      v-if="open"
      ref="floatingRef"
      :style="floatingStyle"
      data-slip class="z-300 w-60 max-h-[70vh] overflow-y-auto rounded-md border border-border bg-popover py-1 shadow-lg"
      role="dialog"
      :aria-label="`Actions for ${item.name}`"
    >
      <template v-if="!asContainer">
        <AppButton v-if="!loot" variant="menu" size="sm" block :class="['rounded-none', duplicate]" label="Drop to chat" @click="pick('drop-to-chat')">
          <template #icon><IconArrowUp class="h-3.5 w-3.5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
        <AppButton
          v-if="item.quantity > 1"
          variant="menu"
          size="sm"
          block
          :class="['rounded-none', duplicate]"
          label="Split stack"
          @click="pick('split-stack')"
        >
          <template #icon><IconScissors class="h-3.5 w-3.5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
        <AppButton v-if="sellable" variant="menu" size="sm" block :class="['rounded-none', duplicate]" label="List for sale" @click="pick('sell-item')">
          <template #icon><IconShop class="h-3.5 w-3.5 shrink-0 text-muted-foreground" /></template>
        </AppButton>
      </template>

      <AppButton
        v-if="asContainer || canHoldItems"
        variant="menu"
        size="sm"
        block
        class="rounded-none"
        :label="asContainer ? 'Use as a plain item' : 'Use as a container'"
        @click="toggleContainer"
      >
        <template #icon>
          <component :is="asContainer ? IconPackage : IconPackageOpen" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </template>
      </AppButton>

      <template v-if="moveTargets.length">
        <p class="px-3 pt-2 pb-1 text-label text-muted-foreground border-t border-border mt-1">Move to</p>
        <AppButton
          v-for="target in moveTargets"
          :key="target.key"
          variant="menu"
          size="sm"
          block
          class="rounded-none"
          :label="target.label"
          @click="move(target)"
        />
      </template>

      <template v-if="!loot && giveTargets?.length">
        <p class="px-3 pt-2 pb-1 text-label text-muted-foreground border-t border-border mt-1">Give to</p>
        <!-- A stack asks how many first; a single thing or a container goes whole. -->
        <GiveCountPicker
          v-if="giving"
          class="px-3 pb-2"
          :name="item.name"
          :quantity="item.quantity"
          :target-name="giving.name"
          @confirm="confirmGive"
          @back="giving = null"
        />
        <template v-else>
          <AppButton
            v-for="target in giveTargets"
            :key="target.id"
            variant="menu"
            size="sm"
            block
            class="rounded-none"
            :label="target.name"
            @click="give(target)"
          />
        </template>
      </template>

      <AppButton
        variant="menu"
        tone="danger"
        size="sm"
        block
        :class="['rounded-none border-t border-border mt-1', duplicate]"
        label="Remove"
        @click="pick('remove')"
      >
        <template #icon><IconDelete class="h-3.5 w-3.5 shrink-0" /></template>
      </AppButton>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
/**
 * The inventory row's overflow menu. On a phone the name had to share its row
 * with five icon buttons and truncated to a few letters, so the secondary
 * actions live here instead, plus "Move to…" so moving an item does not depend
 * on dragging it (a touch drag fights the page scroll).
 *
 * Where the row also shows its actions inline (a hover screen with room),
 * `inlineActions` hides their copies here, leaving the menu to what only it
 * offers: moving, and switching an item between plain item and container.
 * A container's own header uses the same menu with `asContainer`.
 *
 * For the DM (#1437 t7) "Give to…" stands beside the trigger and takes the place of
 * "Drop to chat" and the "Give to" list; a player keeps both.
 */
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { ICON_TOUCH_TARGET } from "@/components/common/controls/appButtonVariants";
import GiveCountPicker from "@/components/inventory/GiveCountPicker.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";
import { useRowLoot } from "@/components/inventory/rowLoot";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import {
  IconArrowUp,
  IconDelete,
  IconMore,
  IconPackage,
  IconPackageOpen,
  IconScissors,
  IconShop,
} from "@/lib/icons";
import type { InventoryLocation, PartyInventoryItem } from "@/types/inventory.types";

export interface MoveTarget {
  key: string;
  label: string;
  location: InventoryLocation | "stash";
  containerId: string | null;
}

export interface GiveTarget {
  id: string;
  name: string;
}

const { item, moveTargets, inlineActions, giveTargets, asContainer } = defineProps<{
  item: PartyInventoryItem;
  sellable?: boolean;
  moveTargets: MoveTarget[];
  /** The row shows drop, split, sell and remove inline at hover widths. */
  inlineActions?: boolean;
  /** The menu sits on a container's header: offers to make it a plain item again. */
  asContainer?: boolean;
  /** A plain item that can hold things: offers to use it as a container. */
  canHoldItems?: boolean;
  /** Other party members this row can be handed to; none hides the "Give to" group. */
  giveTargets?: GiveTarget[];
}>();

const emit = defineEmits<{
  "drop-to-chat": [];
  "split-stack": [];
  "sell-item": [];
  remove: [];
  move: [location: InventoryLocation | "stash", containerId: string | null];
  /** `quantity` is null for the whole row. */
  give: [toMemberId: string, quantity: number | null];
  "toggle-container": [];
}>();

const loot = useRowLoot(() => item);

/** Hides an entry the row already shows inline, at exactly the widths it shows it. */
const duplicate = computed(() => (inlineActions ? "[@media(hover:hover)]:sm:hidden" : ""));

const open = ref(false);
const triggerRef = ref<HTMLElement | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(triggerRef, open, () => {
  open.value = false;
});

function pick(action: "drop-to-chat" | "split-stack" | "sell-item" | "remove") {
  open.value = false;
  if (action === "drop-to-chat") emit("drop-to-chat");
  else if (action === "split-stack") emit("split-stack");
  else if (action === "sell-item") emit("sell-item");
  else emit("remove");
}

function toggleContainer() {
  open.value = false;
  emit("toggle-container");
}

// Only a stack of plain things asks how many; a container goes whole, contents with it.
const giving = ref<GiveTarget | null>(null);
// However the menu shuts (a pick, the trigger, a click outside), it reopens on its list,
// not on a half-finished "How many to X?" for a give that was walked away from.
watch(open, (isOpen) => {
  if (!isOpen) giving.value = null;
});

function give(target: GiveTarget) {
  if (item.quantity > 1 && !asContainer && !item.is_container) {
    giving.value = target;
    return;
  }
  open.value = false;
  emit("give", target.id, null);
}

function confirmGive(quantity: number | null) {
  const target = giving.value;
  if (!target) return;
  open.value = false;
  giving.value = null;
  emit("give", target.id, quantity);
}

function move(target: MoveTarget) {
  open.value = false;
  emit("move", target.location, target.containerId);
}
</script>
