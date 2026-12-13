<template>
  <div
    v-if="shown"
    role="group"
    aria-label="Combatants not on the map"
    data-testid="play-placement-prompt"
    class="absolute left-1/2 top-3 z-20 flex max-w-[90%] -translate-x-1/2 flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border bg-card px-3 py-2 shadow-lg"
  >
    <p class="text-label-lg text-foreground">{{ count }} not on the map yet</p>
    <div class="flex items-center gap-2">
      <AppButton variant="outline" size="sm" label="Place them" tooltip="Drag each portrait from the list onto the map" @click="answer()" />
      <AppButton v-if="foes > 0" variant="primary" size="sm" label="Place all" tooltip="Seat every foe on the map for you" @click="answer('place-all')" />
      <AppButton variant="ghost" size="sm" label="Skip" @click="answer()" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useStorage } from "@vueuse/core";
import AppButton from "@/components/common/controls/AppButton.vue";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

/** Where the answers are remembered, per device: one entry per fight (its encounter id and when it started). */
const PLACEMENT_ASKED_KEY = "grimoire:play-placement-asked";

/**
 * Asked once per fight when combatants have no square on the map: "N not on the map yet", with Place them (the tray
 * is where to drag), Place all (seat the foes for me) and Skip. Any answer is remembered for this fight, so a turn
 * change or a refresh never asks again; a fight begun afresh is a new key and asks again.
 */
const props = defineProps<{
  /** Everyone with no square. */
  count: number;
  /** Of them, the foes "Place all" can seat (heroes are left to their players). */
  foes: number;
  /** Which fight this is (encounter id and start), or null while that is not known: nothing is asked then. */
  askKey: string | null;
}>();
const emit = defineEmits<{ "place-all": [] }>();

const asked = useStorage<Record<string, true>>(PLACEMENT_ASKED_KEY, {}, safeLocalStorage());
const shown = computed(() => props.count > 0 && props.askKey !== null && !asked.value[props.askKey]);

function answer(what?: "place-all") {
  if (props.askKey !== null) asked.value = { ...asked.value, [props.askKey]: true };
  if (what === "place-all") emit("place-all");
}
</script>
