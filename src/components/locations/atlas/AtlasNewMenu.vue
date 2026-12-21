<template>
  <!-- The one "New" of the places card (#1460, design 13 frames 03 and 31). Free rolls wear the die and are
       always here; only "Generate a place" costs credits, so only it wears the sparkle. -->
  <MenuPopover label="New in the Atlas" align="center">
    <template #trigger="{ toggle, open }">
      <AppButton
        variant="primary"
        size="sm"
        :icon="IconAdd"
        :loading="populating"
        :label="populating ? 'Populating…' : 'New'"
        aria-haspopup="menu"
        :aria-expanded="open"
        @click="toggle"
      />
    </template>
    <template #default="{ close }">
      <AppButton
        v-for="entry in entries"
        :key="entry.key"
        variant="menu"
        size="md"
        block
        class="rounded-none"
        role="menuitem"
        :icon="entry.icon"
        :label="entry.label"
        :disabled="entry.disabled"
        @click="
          close(false);
          entry.run();
        "
      />
    </template>
  </MenuPopover>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { usePopulateLocations, usePopulatePlanarLocations } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";
import { IconAdd, IconDice, IconFaction, IconGenerate, IconPopulate, type AppIcon } from "@/lib/icons";
import { pluralizeCount } from "@/lib/utils";
import { useCampaignStore } from "@/stores/campaign";

const { at, gateQuotaError } = defineProps<{
  /** The place on the table: new places and rolls go inside it. */
  at: { id: string; name: string } | null;
  /** The card's create gate: opens the paywall and returns true when the free-tier cap was hit. */
  gateQuotaError: (error: unknown) => boolean;
}>();

const emit = defineEmits<{ "place-inside": [parentId: string]; "place-anywhere": [] }>();

const { open: openGenerator } = useOpenGenerator();
const campaignStore = useCampaignStore();
const toast = useToast();

/** A tavern or shop rolled from tables (no model is asked), set in the place on the table. */
function rollPlace(kind: "tavern" | "shop") {
  openGenerator(kind, at ? { inputs: { parent_id: at.id } } : {});
}

const populateMutation = usePopulateLocations();
const planarMutation = usePopulatePlanarLocations();
const populating = computed(() => populateMutation.isPending.value || planarMutation.isPending.value);

// The outcome of a populate is a toast: the menu is shut by the time it lands.
async function handlePopulate() {
  try {
    const count = await populateMutation.mutateAsync();
    if (count === 0) toast.info("Every place from your setting is already in the Atlas.");
    else toast.success(`Added ${pluralizeCount(count, "place", "places")} from your setting.`);
  } catch (e) {
    if (gateQuotaError(e)) return; // free-tier cap hit → paywall, not a raw error
    toast.error(toast.fromError(e, "The setting's places could not be added."));
  }
}

async function handlePopulatePlanes() {
  try {
    const count = await planarMutation.mutateAsync();
    if (count === 0) toast.info("Every plane of existence is already in the Atlas.");
    else toast.success(`Added ${pluralizeCount(count, "plane", "planes")}.`);
  } catch (e) {
    if (gateQuotaError(e)) return;
    toast.error(toast.fromError(e, "The planes could not be added."));
  }
}

interface Entry {
  key: string;
  label: string;
  icon: AppIcon;
  disabled?: boolean;
  run: () => void;
}

const entries = computed<Entry[]>(() => {
  const list: Entry[] = [];
  if (at) {
    list.push({ key: "inside", label: `Place inside ${at.name}`, icon: IconAdd, run: () => emit("place-inside", at.id) });
  }
  list.push(
    { key: "anywhere", label: "Place anywhere", icon: IconAdd, run: () => emit("place-anywhere") },
    { key: "tavern", label: "Tavern, from tables", icon: IconDice, run: () => rollPlace("tavern") },
    { key: "shop", label: "Shop, from tables", icon: IconDice, run: () => rollPlace("shop") },
    { key: "planes", label: "Populate planes", icon: IconFaction, disabled: populating.value, run: () => void handlePopulatePlanes() },
    { key: "setting", label: "Populate from a setting", icon: IconPopulate, disabled: populating.value, run: () => void handlePopulate() },
  );
  if (campaignStore.canGenerate) {
    list.push({ key: "generate", label: "Generate a place", icon: IconGenerate, run: () => openGenerator("location") });
  }
  return list;
});
</script>
