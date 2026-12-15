<!--
  A rail control's name, on hover and on keyboard focus (a `title` shows on hover only). Teleported, so the rail's
  scrolling zone cannot clip it. The control carries the accessible name itself.
-->
<template>
  <div
    ref="anchor"
    class="flex justify-center"
    @mouseenter="show"
    @mouseleave="visible = false"
    @focusin="show"
    @focusout="visible = false"
    @click="visible = false"
  >
    <slot />
  </div>
  <!-- z-150: the flyouts' tier (see RailFlyout), under the modal layer. -->
  <Teleport to="body">
    <div
      v-if="visible && !disabled"
      role="tooltip"
      class="pointer-events-none fixed z-150 flex -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded border border-border bg-popover px-2 py-1 text-caption text-foreground shadow-lg"
      :style="position"
    >
      <slot name="tip">{{ text }}</slot>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, useTemplateRef } from "vue";
import { useIsTouch } from "@/composables/useBreakpoint";

const { text = "", disabled = false } = defineProps<{
  text?: string;
  /** While the control's flyout is open, its name would sit on top of it. */
  disabled?: boolean;
}>();

const isTouch = useIsTouch();
const anchor = useTemplateRef("anchor");
const visible = ref(false);
const position = ref({ left: "0px", top: "0px" });

function show() {
  const box = anchor.value?.getBoundingClientRect();
  if (!box || isTouch.value) return;
  position.value = { left: `${box.right + 6}px`, top: `${box.top + box.height / 2}px` };
  visible.value = true;
}
</script>
