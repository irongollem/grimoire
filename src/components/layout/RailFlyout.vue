<!--
  What a rail button opens. Only a click opens it, never a hover. Once opened the content stays mounted and is only
  hidden, so a dialog opened from inside it (New campaign, Start session) outlives the flyout closing.
-->
<template>
  <div ref="anchor" class="flex justify-center">
    <slot name="trigger" :open="open" :toggle="toggle" />
  </div>
  <Teleport to="body">
    <div
      v-if="mounted"
      v-show="open"
      ref="panel"
      role="dialog"
      :aria-label="label"
      tabindex="-1"
      data-slip
      data-rail-flyout
      class="fixed z-150 rounded-md border border-border bg-popover text-foreground shadow-lg"
      :class="[panelClass, scroll ? 'overflow-y-auto' : '']"
      :style="position"
    >
      <slot :close="close" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch, type CSSProperties } from "vue";
import { useRoute } from "vue-router";
import { useHotkeys } from "@/composables/useHotkeys";

const { label, panelClass = "w-60", eager = false, scroll = true } = defineProps<{
  label: string;
  panelClass?: string;
  /** Mount the content before the first opening: it has work to do while unseen. */
  eager?: boolean;
  /** Off for content with its own dropdown, which a scrolling panel would cut off. */
  scroll?: boolean;
}>();

const route = useRoute();
const anchor = useTemplateRef("anchor");
const panel = useTemplateRef("panel");
const open = ref(false);
const mounted = ref(eager);
const position = ref<CSSProperties>({});

/** Beside the button: hung from its top in the upper half of the screen, from its bottom in the lower. */
function place() {
  const box = anchor.value?.getBoundingClientRect();
  if (!box) return;
  const height = window.innerHeight;
  const left = `${box.right + 6}px`;
  if (box.top > height / 2) {
    const bottom = Math.max(8, height - box.bottom);
    position.value = { left, bottom: `${bottom}px`, maxHeight: scroll ? `${height - bottom - 8}px` : undefined };
  } else {
    const top = Math.max(8, box.top);
    position.value = { left, top: `${top}px`, maxHeight: scroll ? `${height - top - 8}px` : undefined };
  }
}

async function toggle() {
  if (open.value) return close();
  place();
  mounted.value = true;
  open.value = true;
  await nextTick();
  // Teleported to the end of the page, so Tab from the button would not reach it.
  const first = panel.value?.querySelector<HTMLElement>("a[href], button:not([disabled])");
  (first ?? panel.value)?.focus();
}

function close() {
  const hadFocus = panel.value?.contains(document.activeElement) ?? false;
  open.value = false;
  if (hadFocus) anchor.value?.querySelector<HTMLElement>("a, button, [tabindex]")?.focus();
}

function onOutsidePointer(event: PointerEvent) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (panel.value?.contains(target) || anchor.value?.contains(target)) return;
  // A modal (`fixed inset-0`) or a picker opened from in here is teleported away, so it is outside only in the DOM.
  if (target.closest(".fixed.inset-0, [data-nested-popover]")) return;
  close();
}

function listen(on: boolean) {
  const method = on ? "addEventListener" : "removeEventListener";
  document[method]("pointerdown", onOutsidePointer as EventListener, true);
  window[method]("resize", place);
}

watch(open, listen);
watch(
  () => route.fullPath,
  () => (open.value = false),
);
onBeforeUnmount(() => listen(false));

// `dismiss` rather than the overlay layer: an open flyout must not switch off the page's other keys.
useHotkeys(
  () => [{ combo: "escape", description: "Close the menu", hidden: true, dismiss: true, allowInTextEntry: true, handler: close }],
  { enabled: () => open.value },
);
</script>
