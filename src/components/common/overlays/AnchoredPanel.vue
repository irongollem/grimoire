<template>
  <Teleport v-if="!isPhone" to="body">
    <div
      v-if="open"
      ref="floatingRef"
      data-slip
      role="dialog"
      :aria-label="title"
      class="z-300 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-border bg-popover text-foreground shadow-lg"
      :class="panelClass"
      :style="floatingStyle"
    >
      <p v-if="titled" class="px-3 pt-3 text-heading-xs font-semibold text-foreground">{{ title }}</p>
      <slot />
    </div>
  </Teleport>
  <MobileSheet v-else v-model:open="open" :title="title">
    <slot />
  </MobileSheet>
</template>

<script setup lang="ts">
import { toRef } from "vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { useBelow } from "@/composables/useBreakpoint";

/**
 * A control's panel: a popover anchored to the control beside a pointer, a bottom sheet on a phone. Its own file so a control
 * that sits on a page's first paint (the Roll with chip in the player header, the Ruling button on every hero of the party
 * widget) can load it on first open, with the positioning and the sheet, instead of carrying them on every cold load (#1437).
 * It mounts already open, which the popover and the sheet both handle.
 */
const { anchor, title, titled = false, panelClass = "" } = defineProps<{
  /** What the popover is anchored to: the control's own element. */
  anchor: Element | null;
  /** The dialog's name, and the sheet's heading. */
  title: string;
  /** Show the title at the top of the popover too (the sheet always shows it). */
  titled?: boolean;
  /** The popover's width and padding. */
  panelClass?: string;
}>();
const open = defineModel<boolean>("open", { required: true });

const isPhone = useBelow("md");
const { floatingRef, floatingStyle } = useAnchoredPopover(toRef(() => anchor), open, () => (open.value = false));
</script>
