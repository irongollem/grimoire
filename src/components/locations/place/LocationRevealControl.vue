<template>
  <!--
    A location's reveal, in the app's one reveal control.

    Locations have an unusually rich "what": a player who can see a place does
    not automatically see its description, its inhabitants, its stock or its
    map. Those four switches lived only inside the full editor, so glancing at
    a place and revealing it meant opening an edit form — the thing this exists
    to avoid.
  -->
  <RevealControl
    :adapter="adapter"
    :entity-name="location.name"
    :form="form"
    :book-entry="{ type: 'location', id: location.id }"
  >
    <template #what>
      <p class="mb-2 text-eyebrow font-semibold text-muted-foreground">
        THEY ALSO SEE
      </p>
      <div class="flex flex-col gap-1">
        <RevealOption
          v-for="option in shareOptions"
          :key="option.key"
          :label="option.label"
          :checked="draft[option.key]"
          @toggle="toggleShare(option.key)"
        />
      </div>
    </template>
  </RevealControl>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import RevealControl from "@/components/common/reveal/RevealControl.vue";
import RevealOption from "@/components/common/reveal/RevealOption.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { audienceRevealAdapter } from "@/lib/reveal";
import type { RevealForm } from "@/lib/reveal";
import { hasAnyMapLayer } from "@/lib/locations/mapStack";
import { parseWindow } from "@/mapwright/public/window";
import { STORE_LOCATION_TYPES } from "@/types/location.types";
import type { AudienceValue } from "@/types/audience.types";
import type { Location } from "@/types/location.types";

const { location, form = "button" } = defineProps<{
  location: Location;
  form?: RevealForm;
}>();

type ShareKey = "is_description_shared" | "is_npcs_shared" | "is_inventory_shared" | "is_map_shared";

const { mutate: updateLocation } = useUpdateLocation();
const { data: partyData } = useActiveParty();

/**
 * Local optimistic state synced from the row, so a toggle lands instantly and
 * the control does not wait for a refetch to redraw. Same pattern as
 * ItemDetailPanel.
 */
const audience = ref<AudienceValue>({ audience: location.audience, audience_members: [...location.audience_members] });
const draft = ref<Record<ShareKey, boolean>>({
  is_description_shared: location.is_description_shared,
  is_npcs_shared: location.is_npcs_shared,
  is_inventory_shared: location.is_inventory_shared,
  is_map_shared: location.is_map_shared,
});

watch(
  () => location,
  (next) => {
    audience.value = { audience: next.audience, audience_members: [...next.audience_members] };
    draft.value = {
      is_description_shared: next.is_description_shared,
      is_npcs_shared: next.is_npcs_shared,
      is_inventory_shared: next.is_inventory_shared,
      is_map_shared: next.is_map_shared,
    };
  },
);

// Saving is passed to the adapter rather than done in a watcher on `audience`:
// the save refetches, the refetch pushes a new array into the ref, and a
// watcher would treat that changed identity as another edit — writing forever,
// with an embedding call behind every write.
const adapter = audienceRevealAdapter(
  audience,
  () => (partyData.value ?? []).map((m) => m.id),
  (next) => updateLocation({ id: location.id, update: next }),
);

/** Stock only means something where a location can hold any. */
const shareOptions = computed(() => {
  const options: Array<{ key: ShareKey; label: string }> = [
    { key: "is_description_shared", label: "Full description" },
    { key: "is_npcs_shared", label: "People here" },
  ];
  // A window on an ancestor's map has no layer of its own.
  if ((hasAnyMapLayer(location) || parseWindow(location.map_recipe)) && !location.is_battle_map) {
    options.push({ key: "is_map_shared", label: "Map" });
  }
  if (STORE_LOCATION_TYPES.has(location.location_type)) {
    options.push({ key: "is_inventory_shared", label: "Wares" });
  }
  return options;
});

function toggleShare(key: ShareKey) {
  draft.value = { ...draft.value, [key]: !draft.value[key] };
  updateLocation({ id: location.id, update: { [key]: draft.value[key] } });
}
</script>
