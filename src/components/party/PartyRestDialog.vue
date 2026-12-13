<template>
  <AppModal :open="rest !== null" size="sm" @close="emit('close')">
    <ModalHeader :title="shown === 'short' ? 'Short rest' : 'Long rest'" :icon="shown === 'short' ? IconMoon : IconSun" tone="primary" />

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-3">
      <p class="text-caption text-muted-foreground">{{ explanation }}</p>
      <PartyHeroChecklist v-model="picked" :heroes="rows" />
    </div>

    <div class="flex shrink-0 flex-wrap justify-end gap-2 px-5 pb-5">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('close')" />
      <AppButton v-if="shown === 'short'" variant="subtle" size="sm" label="Take it now, no dice" :disabled="!chosen.length" @click="emit('restNow', chosen)" />
      <AppButton variant="primary" size="sm" :label="confirmLabel" :disabled="!chosen.length" @click="confirm" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import { isDeadHero } from "@/composables/party/usePartyRest";
import { IconMoon, IconSun } from "@/lib/icons";
import type { PartyMember } from "@/types/party.types";
import PartyHeroChecklist from "./PartyHeroChecklist.vue";

const { rest, heroes, preset, slowHealing } = defineProps<{
  /** The rest being set up, or null when the dialog is closed. */
  rest: "short" | "long" | null;
  heroes: readonly PartyMember[];
  /** Ticked when the dialog opens. */
  preset: readonly string[];
  slowHealing: boolean;
}>();
const emit = defineEmits<{
  close: [];
  longRest: [members: PartyMember[]];
  callShort: [members: PartyMember[]];
  restNow: [members: PartyMember[]];
}>();

// Kept while the dialog animates shut, so it does not turn into the other rest on the way out.
const shown = ref<"short" | "long">("long");
const picked = ref<string[]>([]);
watch(
  () => rest,
  (next) => {
    if (next === null) return;
    shown.value = next;
    picked.value = preset.filter((id) => heroes.some((h) => h.id === id && !isDeadHero(h)));
  },
  { immediate: true },
);

const rows = computed(() => heroes.map((h) => ({ id: h.id, name: h.name, note: isDeadHero(h) ? "dead" : undefined })));
const chosen = computed(() => heroes.filter((h) => picked.value.includes(h.id) && !isDeadHero(h)));

const explanation = computed(() => {
  if (shown.value === "short") return "Each hero spends hit dice on their own sheet. You can take it for anyone who does not.";
  if (slowHealing) return "Slow Natural Healing: each hero spends hit dice on their own sheet. You can take it for anyone who does not.";
  return "Applies at once to every ticked hero.";
});
const confirmLabel = computed(() => {
  if (shown.value === "short") return "Call short rest";
  return slowHealing ? "Call long rest" : "Rest now";
});

function confirm() {
  if (shown.value === "short") emit("callShort", chosen.value);
  else emit("longRest", chosen.value);
}
</script>
