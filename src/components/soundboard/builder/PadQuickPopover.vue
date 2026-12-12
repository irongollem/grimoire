<template>
  <Teleport to="body">
    <div
      v-if="open"
      :ref="(el) => (floatingRef = el as HTMLElement | null)"
      data-slip
      role="dialog"
      :aria-label="`Edit ${padName}`"
      :style="floatingStyle"
      class="z-50 w-75 rounded-md border border-foreground bg-card p-3 shadow-[0.25rem_0.25rem_0_0_var(--color-foreground)]"
    >
      <header class="mb-3 flex items-center justify-between gap-2">
        <h3 class="truncate font-cinzel text-body font-bold text-foreground">{{ padName }}</h3>
        <div class="flex shrink-0 items-center gap-1">
          <AutosaveStatus v-if="editor" :status="editor.autosave.status.value" :error="editor.autosave.saveError.value" />
          <AppButton variant="ghost" size="icon-sm" :icon="IconClose" aria-label="Close" @click="close" />
        </div>
      </header>
      <PadQuickEditor
        ref="editor"
        :pad-id="padId"
        :limited="limited"
        @more="emit('more')"
        @removed="emit('close')"
      />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { toRef, useTemplateRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { IconClose } from "@/lib/icons";
import PadQuickEditor from "./PadQuickEditor.vue";

const { open, padId, padName, anchor, limited = false } = defineProps<{
  open: boolean;
  padId: string;
  padName: string;
  /** The pad's own element: the popover sits beside it. */
  anchor: Element | null;
  limited?: boolean;
}>();
const emit = defineEmits<{ close: []; more: [] }>();

const editor = useTemplateRef<InstanceType<typeof PadQuickEditor>>("editor");
const triggerRef = toRef(() => anchor);
const isOpen = toRef(() => open);
const { floatingRef, floatingStyle } = useAnchoredPopover(triggerRef, isOpen, close);

// Flush a pending edit before the panel goes away.
async function close() {
  if (editor.value?.confirming) return;
  await editor.value?.autosave.saveNow();
  emit("close");
}
</script>
