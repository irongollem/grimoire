<template>
  <AppModal :open="open" size="sm" align="sheet" :labelled-by="titleId" @close="close">
    <header class="border-b border-border px-5 py-4">
      <p class="text-eyebrow font-bold uppercase text-muted-foreground">Battle map</p>
      <h2 :id="titleId" class="text-balance break-words text-heading-sm font-bold text-foreground">Choose a map</h2>
    </header>

    <div class="flex flex-col gap-2 px-5 py-4">
      <span class="text-label-lg text-muted-foreground">Where is this fight?</span>
      <EntityCombobox
        :model-value="placeId"
        :options="allLocations ?? []"
        placeholder="No location"
        @update:model-value="choose($event || null)"
      />
      <p v-if="reason" data-testid="choose-map-reason" class="text-caption text-tone-caution">{{ reason }}</p>
      <p v-else-if="placeId" data-testid="choose-map-ready" class="text-caption text-muted-foreground">This place has a map the fight can use.</p>
    </div>

    <footer class="flex justify-end border-t border-border px-5 py-4">
      <AppButton variant="subtle" size="md" label="Done" @click="close" />
    </footer>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * Choose a map (epic #1437 decision 1): the one place to link a fight to the place whose map it plays on, opened from
 * the "No battle map for this fight" line. It saves as you pick (the editors are moving to autosave), so Done only
 * leaves; nothing navigates. Once the place is saved, the gate that decides whether a map can be played says why not
 * when it cannot (no map, grid not lined up), through the same `useCombatExploration` the Play screen reads.
 */
import { computed, ref, useId, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import { useCombatExploration } from "@/composables/encounters/useCombatExploration";
import { useUpdateEncounter } from "@/composables/encounters/useEncounters";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";

const { encounterId, locationId = null } = defineProps<{
  encounterId: string;
  /** The fight's place now. */
  locationId?: string | null;
}>();
const open = defineModel<boolean>("open", { required: true });

const titleId = useId();
const toast = useToast();
const update = useUpdateEncounter();
const { data: allLocations } = useAllLocations();
const { battleMapDisabledReason } = useCombatExploration(() => encounterId);

/** What the picker shows: the saved place, or the pick while its save is in flight. */
const picked = ref<string | null>(locationId);
watch(() => locationId, (id) => { picked.value = id; });
const placeId = computed(() => picked.value ?? "");
const reason = computed(() => (picked.value ? battleMapDisabledReason.value : ""));

async function choose(next: string | null) {
  if (next === picked.value) return;
  const before = picked.value;
  picked.value = next;
  try {
    await update.mutateAsync({ id: encounterId, update: { location_id: next } });
  } catch (e) {
    // The pick did not land: the picker goes back to the place the fight really has, and the dialog stays open.
    picked.value = before;
    toast.error(toast.fromError(e, "Could not link the fight to that place."));
  }
}

function close() {
  open.value = false;
}
</script>
