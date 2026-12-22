<template>
  <div class="flex flex-col gap-2">
    <p class="text-caption text-muted-foreground">{{ copy.hint }}</p>
    <p v-if="copy.aside" class="text-caption text-muted-foreground">{{ copy.aside }}</p>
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
    <p v-if="idle" class="text-caption text-muted-foreground">{{ idleNote }}</p>
  </div>
</template>

<script lang="ts">
import type { LockRefusal } from "@/mapwright/composables/useMapLocks";

/** The words of one maker's lock. */
export interface LockCopy {
  hint: string;
  /** A second line, for a lock that has nothing to do as the recipe stands. */
  aside?: string;
  refusals: Record<LockRefusal, string>;
}

export const TOWN_LOCK_COPY: LockCopy = {
  hint: "Draw a ring round a part you like. Its streets, houses and names then stay through every roll.",
  refusals: {
    tooSmall: "Too small. Draw a wider ring.",
    overlap: "That ring runs into a locked part. Unlock it first, or draw clear of it.",
    notDrawn: "The map is not drawn yet. Ring it again once it is.",
    dropped: "The map changed while that was being locked, so nothing was locked. Ring it again.",
    nothing: "Nothing stands there to lock.",
    tooBig: "That is more than a map can keep. Lock a smaller part.",
    failed: "That part could not be locked. Try again.",
  },
};

export const LAND_LOCK_COPY: LockCopy = {
  hint: "Draw a ring round a stretch of border. It stays where it is, and is never disputed, in every year both realms stand.",
  refusals: {
    ...TOWN_LOCK_COPY.refusals,
    nothing: "No border runs through that ring.",
    overlap: "That ring runs into a held stretch. Unlock it first, or draw clear of it.",
    tooBig: "A land keeps 24 held stretches at most. Unlock one first.",
  },
};

/** The land's second line while `contested` is 0. */
export const LAND_LOCK_STILL = "Borders only move on a land with Contested above its lowest.";
</script>

<script setup lang="ts">
/** The lock tool's panel on the Roll a map screen (#1456). `useMapLocks` holds the rules. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useHotkeys, type HotkeyBinding } from "@/composables/useHotkeys";
import { IconDelete, IconUndo } from "@/lib/icons";
import type { MapLocks } from "@/mapwright/composables/useMapLocks";

const {
  locks,
  disabled = false,
  copy = TOWN_LOCK_COPY,
  idle = 0,
} = defineProps<{
  locks: MapLocks;
  disabled?: boolean;
  copy?: LockCopy;
  /** How many kept rings hold nothing on the map as it stands: a land's border moved out from under them. */
  idle?: number;
}>();

const idleNote = computed(() =>
  idle === 1 ? "One held ring touches no border now, so it holds nothing." : `${idle} held rings touch no border now, so they hold nothing.`,
);

const note = computed(() => {
  if (locks.pending.value) return "Locking…";
  return locks.refused.value ? copy.refusals[locks.refused.value] : null;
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
