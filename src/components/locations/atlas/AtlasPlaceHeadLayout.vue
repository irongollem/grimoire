<template>
  <!--
    How the head of the details card is laid out, the DM's and the player's (design 13, frames 03, 15, 17 and 20).
    The phone's head is a small square, the name, one line saying what and where, and one row of buttons. The desk
    head adds the way up over them, and the chips under the name.
  -->
  <header v-if="compact" class="flex flex-col gap-3" data-testid="place-head-compact">
    <div class="flex items-center gap-3">
      <slot name="picture" />
      <div class="min-w-0 flex-1">
        <h2 class="break-words text-heading font-bold leading-tight text-foreground">{{ name || "Unnamed Location" }}</h2>
        <slot name="subtitle" />
      </div>
    </div>
    <slot name="lead" />
    <div class="flex items-center gap-2">
      <slot name="actions" />
    </div>
  </header>
  <header v-else class="@container flex flex-col gap-2">
    <!--
      Every ancestor is a target, so climbing is one click. One line that scrolls sideways: a wrapping trail would
      change the head's height from place to place.
    -->
    <div class="flex items-center gap-2">
      <nav class="atlas-trail flex h-5 min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap" aria-label="Ancestors">
        <template v-for="(step, i) in trail" :key="step.id">
          <AppButton variant="ghost" size="inline-xs" class="max-w-40 shrink-0 truncate" :label="step.name" @click="emit('select', step.id)" />
          <IconChevronRight v-if="i < trail.length - 1" class="h-3 w-3 shrink-0 text-muted-foreground/50" />
        </template>
      </nav>
      <!-- Widening and folding belong to the floating card; below lg it is the page itself. -->
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="max-lg:hidden"
        :icon="IconMaximize"
        :active="store.atlasDetailsWide"
        :aria-label="store.atlasDetailsWide ? 'Narrow the card' : 'Widen the card'"
        @click="store.atlasDetailsWide = !store.atlasDetailsWide"
      />
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="max-lg:hidden"
        :icon="IconChevronRight"
        aria-label="Fold the details"
        @click="store.atlasDetailsOpen = false"
      />
    </div>

    <div class="flex gap-3">
      <slot name="picture" />
      <div class="min-w-0 flex-1">
        <h2 class="break-words text-heading font-bold text-foreground">{{ name || "Unnamed Location" }}</h2>
        <slot name="meta" />
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconChevronRight, IconMaximize } from "@/lib/icons";
import { ancestorPath, type AtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";

const { index, placeId, name, compact = false } = defineProps<{
  index: AtlasIndex;
  placeId: string;
  name: string;
  /** The phone sheet's head (frames 17, 18 and 20). */
  compact?: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const store = useLocationsUiStore();
/** The places above, out of this reader's own index: a place they cannot see is not on the way up. */
const trail = computed(() => ancestorPath(index, placeId).slice(0, -1));
</script>

<style scoped>
/* A scrollbar inside a breadcrumb reads as chrome and steals height. */
.atlas-trail {
  scrollbar-width: none;
}
.atlas-trail::-webkit-scrollbar {
  display: none;
}
</style>
