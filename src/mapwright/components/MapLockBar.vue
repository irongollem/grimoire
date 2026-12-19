<template>
  <div class="flex flex-col gap-2">
    <p class="text-caption text-muted-foreground">
      Draw a ring round a part you like. Its streets, houses and names then stay through every roll.
    </p>
    <div class="flex gap-2">
      <AppButton
        variant="outline"
        size="md"
        class="flex-1 justify-center"
        :icon="IconUndo"
        label="Undo"
        :disabled="disabled || locks.pending.value || !locks.canUndo.value"
        @click="locks.undo()"
      />
      <AppButton
        variant="outline"
        size="md"
        class="flex-1 justify-center"
        :icon="IconDelete"
        label="Unlock"
        :disabled="disabled || locks.pending.value || !locks.selectedId.value"
        @click="locks.remove()"
      />
    </div>
    <p v-if="note" class="text-caption text-muted-foreground" role="status">{{ note }}</p>
  </div>
</template>

<script setup lang="ts">
/** The lock tool's panel on the Roll a map screen (#1456). `useMapLocks` holds the rules. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useHotkeys, type HotkeyBinding } from "@/composables/useHotkeys";
import { IconDelete, IconUndo } from "@/lib/icons";
import type { LockRefusal, MapLocks } from "@/mapwright/composables/useMapLocks";

const { locks, disabled = false } = defineProps<{ locks: MapLocks; disabled?: boolean }>();

const REFUSALS: Record<LockRefusal, string> = {
  tooSmall: "Too small. Draw a wider ring.",
  overlap: "That ring runs into a locked part. Unlock it first, or draw clear of it.",
  notDrawn: "The map is not drawn yet. Ring it again once it is.",
  dropped: "The map changed while that was being locked, so nothing was locked. Ring it again.",
  nothing: "Nothing stands there to lock.",
  tooBig: "That is more than a map can keep. Lock a smaller part.",
  failed: "That part could not be locked. Try again.",
};

const note = computed(() => {
  if (locks.pending.value) return "Locking…";
  return locks.refused.value ? REFUSALS[locks.refused.value] : null;
});

useHotkeys(
  () => {
    const keys: HotkeyBinding[] = [
      { combo: "mod+z", description: "Undo the last lock", handler: () => locks.undo() },
      { combo: "delete", description: "Unlock the selected part", handler: () => locks.remove() },
      { combo: "backspace", description: "Unlock the selected part", handler: () => locks.remove(), hidden: true },
    ];
    if (locks.draft.value) {
      keys.push({ combo: "escape", description: "Drop the ring", handler: () => locks.cancel(), dismiss: true, hidden: true });
    }
    return keys;
  },
  { enabled: () => !disabled },
);
</script>
