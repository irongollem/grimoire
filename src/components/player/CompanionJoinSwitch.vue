<template>
  <div
    class="flex overflow-hidden rounded-md border border-border"
    role="group"
    :aria-label="`Is ${companion.name} joining the fight?`"
  >
    <AppButton
      variant="ghost" size="sm" class="min-h-11 flex-1 rounded-none"
      :active="joining"
      :aria-pressed="joining"
      label="Joining"
      @click="set(true)"
    />
    <AppButton
      variant="ghost" size="sm" class="min-h-11 flex-1 rounded-none"
      :active="!joining"
      :aria-pressed="!joining"
      label="Elsewhere"
      @click="set(false)"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The owner's say in whether their companion fights (#569): writes `companions.combat_ready`, which the fight's
 * roster reads when the fight opens. One control for the encounter panel and the companion's card on People, so the
 * two cannot word it or write it differently. A pet has no switch; callers ask `takesPartInCombat` first (#1115).
 */
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useUpdateCompanion } from "@/composables/encounters/useCompanions";
import { useToast } from "@/composables/useToast";
import type { Companion } from "@/types/companion.types";

const { companion } = defineProps<{ companion: Companion }>();

const { mutateAsync: updateCompanion } = useUpdateCompanion();
const toast = useToast();

/** The player's tap, shown until the row is read again. */
const tapped = ref<boolean | null>(null);
const joining = computed(() => tapped.value ?? companion.combat_ready);
watch(() => [companion.id, companion.combat_ready], () => { tapped.value = null; });

async function set(ready: boolean) {
  if (ready === joining.value) return;
  tapped.value = ready;
  try {
    await updateCompanion({ id: companion.id, update: { combat_ready: ready } });
  } catch (error) {
    tapped.value = null;
    toast.error(toast.fromError(error, "Couldn't change combat readiness."));
  }
}
</script>
