<template>
  <!-- A fixed height: the creature list opens and shuts in flow, and a panel that shrank with it would move Start fight
       away from under the pointer before the click landed. -->
  <AppModal :open="open" size="lg" panel-class="h-[85dvh]" @close="close">
    <ModalHeader title="Who's in this fight?" :subtitle="shown?.name" closeable @close="close" />
    <FightSetupBody v-if="shown" ref="body" :key="shown.id" :encounter="shown" @done="close" />
    <p v-else-if="isError" class="p-5 text-body text-destructive" role="alert">Couldn't load this fight. Close and try again.</p>
    <div v-else class="p-5"><ListSkeleton variant="rows" /></div>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * Setting up a fight over the page it is started from (#1437): pick who is in it, then Start fight. A fight already
 * under way is resumed in the runner instead, so every entry point can hand any encounter to this dialog.
 */
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import FightSetupBody from "@/components/encounters/FightSetupBody.vue";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { useDeleteEncounter, useEncounter } from "@/composables/encounters/useEncounters";
import { useCampaignStore } from "@/stores/campaign";

const { encounterId, discardIfEmpty = false } = defineProps<{
  /** The fight to set up; null while closed. */
  encounterId: string | null;
  /** The fight was made for this dialog: closed with no creatures picked, it is deleted again. */
  discardIfEmpty?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const router = useRouter();
const campaign = useCampaignStore();
const { isEncounterUnderway, runningLoaded } = useRunningEncounters();

// Kept after closing, so the panel holds its content while it animates out.
const lastId = ref("");
/** The encounter found to be not under way, so safe to set up. Decided once per opening: starting it changes the answer. */
const setupId = ref<string | null>(null);
const resumed = ref(false);

watch(
  [() => encounterId, runningLoaded],
  ([id, loaded]) => {
    if (!id) {
      resumed.value = false;
      setupId.value = null;
      return;
    }
    lastId.value = id;
    // Until the fights under way are read, a begun one would pass for new.
    if (setupId.value === id || resumed.value || (!loaded && campaign.activeCampaignId)) return;
    if (!isEncounterUnderway(id)) {
      setupId.value = id;
      return;
    }
    resumed.value = true;
    void router.push(`/encounters/${id}/run`);
    emit("close");
  },
  { immediate: true },
);

const open = computed(() => !!encounterId && !resumed.value);
const { data: encounter, isError } = useEncounter(lastId);
const shown = computed(() => {
  const loaded = encounter.value;
  return loaded && loaded.id === lastId.value && (setupId.value === loaded.id || !encounterId) ? loaded : null;
});

const { mutateAsync: remove } = useDeleteEncounter();
const body = ref<InstanceType<typeof FightSetupBody> | null>(null);

async function close() {
  const id = shown.value?.id;
  const setup = body.value;
  const discard = discardIfEmpty && id !== undefined && setup?.empty === true;
  // An autosave still to be written would otherwise land on a row already deleted.
  if (discard) await setup.flush();
  emit("close");
  if (discard) await remove(id);
}
</script>
