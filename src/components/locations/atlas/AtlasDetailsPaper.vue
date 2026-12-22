<template>
  <!--
    The paper of the details card (design 13, frames 03 and 15), the DM's and the player's: the sheet's page on a
    phone, else the folded slip or the torn card. The torn paper never scrolls or clips; the body inside it does.
  -->
  <div v-if="inSheet" class="@container">
    <slot />
  </div>

  <slot v-else-if="!ui.atlasDetailsOpen && hasPlace" name="slip" />

  <section
    v-else-if="ui.atlasDetailsOpen"
    class="relative h-full max-w-full"
    :class="wide ? 'w-170' : 'w-95'"
    aria-label="Details"
  >
    <div class="torn h-full rounded-lg border border-border bg-card">
      <div class="@container mx-1.5 my-[0.4375rem] h-[calc(100%-0.875rem)] overflow-y-auto p-2.5">
        <slot />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useLocationsUiStore } from "@/stores/ui/locations";

const { inSheet = false, wide = false, hasPlace } = defineProps<{
  /** Below `lg` the card is the page of the bottom sheet: no paper of its own, and it cannot be folded. */
  inSheet?: boolean;
  wide?: boolean;
  /** There is a place for the folded slip to name. */
  hasPlace: boolean;
}>();

const ui = useLocationsUiStore();
</script>
