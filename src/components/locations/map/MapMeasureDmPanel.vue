<template>
  <!-- The measure panel with what only the DM does from it: set the map's scale, and put the trip on the calendar. -->
  <MapMeasurePanel
    v-model:pace="paceId"
    :scale="scale"
    :fixed-scale="fixedScale"
    :points="points"
    :summary="summary"
    @undo="emit('undo')"
    @clear="emit('clear')"
    @close="emit('close')"
  >
    <template #set-scale>
      <AppButton variant="outline" size="xs" label="Set scale" @click="scaleOpen = true" />
    </template>
    <template #edit-scale>
      <AppButton variant="ghost" size="inline-xs" label="Edit scale" @click="scaleOpen = true" />
    </template>
    <template #primary>
      <AppButton
        class="ml-auto"
        variant="primary"
        size="sm"
        :icon="IconAddEvent"
        label="Add to calendar"
        :disabled="!summary"
        @click="eventOpen = true"
      />
    </template>

    <!-- The travel event is the record of a trip; the route itself is not
         kept. Opens prefilled, and the DM can still edit everything. -->
    <EventModal v-model="eventOpen" :prefill="eventPrefill" />

    <MapScaleDialog
      :open="scaleOpen"
      :map-url="mapUrl"
      :stand-url="standUrl"
      :existing="scale"
      :saving="isSavingScale"
      @cancel="scaleOpen = false"
      @save="saveScale"
      @clear="saveScale(null)"
    />
  </MapMeasurePanel>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import EventModal from "@/components/calendar/EventModal.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MapMeasurePanel from "@/components/locations/map/MapMeasurePanel.vue";
import MapScaleDialog from "@/components/locations/map/MapScaleDialog.vue";
import { useUpdateLocationMapScale } from "@/composables/locations/useLocations";
import { useParty } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { IconAddEvent } from "@/lib/icons";
import { routeDescription, routeEventPrefill, type RoutePoint, type RouteSummary } from "@/lib/locations/mapRoute";
import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";
import type { TravelPaceId } from "@/rules/travelPace";
import { useCalendarStore } from "@/stores/calendar";
import { useCampaignStore } from "@/stores/campaign";
import type { MapScale } from "@/types/location.types";

const paceId = defineModel<TravelPaceId>("pace", { required: true });

const { locationId, scale, points, summary, mapUrl, standUrl = null, fixedScale = false } = defineProps<{
  /** The place whose map is measured: whose scale is written. */
  locationId: string;
  /** The picture the scale is marked on, and a Drawing's standing half drawn over it. */
  mapUrl: string | null;
  standUrl?: string | null;
  scale: MapScale | null;
  fixedScale?: boolean;
  points: readonly RoutePoint[];
  summary: RouteSummary | null;
}>();

const emit = defineEmits<{ undo: []; clear: []; close: [] }>();

const campaign = useCampaignStore();
const toast = useToast();

// ── The scale (#932), written live like the pins: there is no Save. ──────────
const scaleOpen = ref(false);
const { mutateAsync: updateScale, isPending: isSavingScale } = useUpdateLocationMapScale();

async function saveScale(next: MapScale | null) {
  try {
    await updateScale({ id: locationId, scale: next });
    scaleOpen.value = false;
  } catch (e) {
    toast.error(toast.fromError(e));
  }
}

// ── Add to calendar ───────────────────────────────────────────────────────────
const eventOpen = ref(false);
const calendar = useCalendarStore();
const { data: party } = useParty();

/** The party members standing at the route's first place: they are the ones
 *  setting out. None when the route starts on open ground. */
const travelerIds = computed(() => {
  const originId = summary?.from?.id;
  const members = party.value;
  if (!originId || !members) return [];
  return members.filter((m) => m.current_location_id === originId).map((m) => m.id);
});

const eventPrefill = computed(() => {
  if (!summary) return undefined;
  const start = { year: campaign.todayYear, month: campaign.todayMonth, day: campaign.todayDay };
  return {
    ...routeEventPrefill(summary, start, calendar.adapter, travelerIds.value),
    description: toTiptapJson(routeDescription(summary)),
  };
});
</script>
