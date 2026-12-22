<template>
  <div class="flex min-w-0 flex-col gap-3">
    <LocationHierarchyPanel
      :location-id="location?.id ?? null"
      :parent-id="draft.selectedParentId"
      :parent-options="parentOptions"
      :all-locations="places"
      :related-location-ids="draft.relatedLocationIds"
      :is-new="!location"
      @update:parent-id="draft.selectedParentId = $event"
      @update:related-location-ids="draft.relatedLocationIds = $event"
      @create-child="createChild"
    />

    <!-- Whether this place is one of its parent's floors (#1125): offered when both ends are site-tier, which is
         every pair `is_level` can hold. -->
    <SiteLevelAssignment v-if="location && levelParent" :location="location" :parent-name="levelParent.name" />

    <div class="flex items-start gap-2">
      <span class="flex w-16 shrink-0 items-center gap-1 pt-1.5 text-label-lg font-semibold text-muted-foreground">
        <IconTag class="h-3.5 w-3.5" />Tags
      </span>
      <div class="flex-1"><TagInput v-model="draft.tags" /></div>
    </div>

    <!-- Optional in-world era bounds: the place is greyed out or hidden outside this range. -->
    <div class="flex items-center gap-2">
      <span class="flex w-16 shrink-0 items-center gap-1 text-label-lg font-semibold text-muted-foreground">
        <IconClock class="h-3.5 w-3.5" />Era
      </span>
      <div class="flex flex-1 items-center gap-1.5">
        <AppInput v-model.number="draft.eraStart" type="number" tone="card" size="body" placeholder="From year…" class="w-0 flex-1" />
        <span class="shrink-0 text-muted-foreground">–</span>
        <AppInput v-model.number="draft.eraEnd" type="number" tone="card" size="body" placeholder="To year…" class="w-0 flex-1" />
      </div>
    </div>

    <!-- Ambient theme: the label the soundboard answers with an ambient scene. Never plays on opening the place. -->
    <div class="flex items-start gap-2">
      <span class="flex w-16 shrink-0 items-center gap-1 pt-1.5 text-label-lg font-semibold text-muted-foreground">
        <IconWind class="h-3.5 w-3.5" />Ambient
      </span>
      <div class="flex flex-1 flex-col gap-1">
        <ThemeField
          v-model="draft.audioTheme"
          slot="ambient"
          title="Ambient"
          blank-title="Use the place above"
          :blank-detail="blankThemeDetail"
        />
        <p class="text-caption text-muted-foreground">
          The ambient scene or sound with this label plays when you press Play ambience on this place, and on its own while the party is here during a session.
        </p>
      </div>
    </div>

    <!-- Climate: blank inherits from the nearest place above that names one, then the campaign. -->
    <div class="flex items-center gap-2">
      <span class="flex w-16 shrink-0 items-center gap-1 text-label-lg font-semibold text-muted-foreground">
        <IconWeather class="h-3.5 w-3.5" />Climate
      </span>
      <AppSelect
        :model-value="draft.climate ?? ''"
        tone="card"
        size="body"
        block
        class="min-w-0 flex-1"
        aria-label="Climate"
        @update:model-value="draft.climate = $event === '' ? null : ($event as Climate)"
      >
        <option value="">{{ inheritedClimateLabel }}</option>
        <option v-for="c in CLIMATES" :key="c" :value="c">{{ CLIMATE_LABELS[c] }}</option>
      </AppSelect>
    </div>

    <!-- Terrain: blank inherits like the climate. It decides which weather hazards apply. -->
    <div class="flex items-center gap-2">
      <span class="flex w-16 shrink-0 items-center gap-1 text-label-lg font-semibold text-muted-foreground">
        <IconMap class="h-3.5 w-3.5" />Terrain
      </span>
      <AppSelect
        :model-value="draft.terrain ?? ''"
        tone="card"
        size="body"
        block
        class="min-w-0 flex-1"
        aria-label="Terrain"
        @update:model-value="draft.terrain = $event === '' ? null : ($event as Terrain)"
      >
        <option value="">{{ inheritedTerrainLabel }}</option>
        <option v-for="t in TERRAINS" :key="t" :value="t">{{ TERRAIN_LABELS[t] }}</option>
      </AppSelect>
    </div>

    <!-- Names: the culture NPCs and names made for this place start from; blank inherits (#1449). -->
    <LocationNamesField v-model="draft.nameCultureId" :parent-id="draft.selectedParentId" :places="places" :name="draft.name" />

    <CampaignScopeField v-model="draft.campaignId" />

    <EntityCalendarSection compact entity-type="location" :entity-id="location?.id ?? null" :entity-name="draft.name || 'Untitled Location'" />

    <!-- Proprietor (store, tavern or inn): the sender's name on a vendor's offer. -->
    <div v-if="STORE_LOCATION_TYPES.has(draft.locationType)" class="flex items-center gap-3">
      <span class="shrink-0 text-label-lg text-foreground">Proprietor</span>
      <EntityCombobox
        :model-value="draft.npcOwnerId"
        :options="npcOptions"
        placeholder="No proprietor set…"
        class="flex-1"
        @update:model-value="draft.npcOwnerId = $event"
      />
    </div>

    <!-- NPCs, encounters and party members here -->
    <LocationResidents v-if="location" :location-id="location.id" :npc-location-ids="npcLocationIds" :all-locations="places" />
  </div>
</template>

<script setup lang="ts">
/**
 * "Facts and links" (design 13, frame 04): everything about a place that is not writing. It edits the draft of
 * `LocationEditor`, which owns saving. It stays mounted while the writing is shown, so nothing typed here is lost.
 */
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useRouter } from "vue-router";
import EntityCalendarSection from "@/components/calendar/EntityCalendarSection.vue";
import CampaignScopeField from "@/components/common/entity/CampaignScopeField.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import TagInput from "@/components/common/controls/TagInput.vue";
import LocationHierarchyPanel from "@/components/locations/atlas/LocationHierarchyPanel.vue";
import LocationNamesField from "@/components/locations/place/LocationNamesField.vue";
import LocationResidents from "@/components/locations/place/LocationResidents.vue";
import SiteLevelAssignment from "@/components/locations/site/SiteLevelAssignment.vue";
import ThemeField from "@/components/soundboard/picker/ThemeField.vue";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { CLIMATE_LABELS, climateAt } from "@/lib/calendar/weather";
import { TERRAIN_LABELS, terrainFrom } from "@/lib/calendar/weatherHazards";
import { IconClock, IconMap, IconTag, IconWeather, IconWind } from "@/lib/icons";
import { describeBlankTheme } from "@/lib/locations/ambience";
import type { PlaceDraft } from "@/lib/locations/placeDraft";
import { isSiteType } from "@/lib/locations/tiers";
import { useCampaignStore } from "@/stores/campaign";
import { CLIMATES, TERRAINS, type Climate, type Terrain } from "@/types/calendar.types";
import { STORE_LOCATION_TYPES } from "@/types/location.types";
import type { Location, LocationSummary } from "@/types/location.types";

const draft = defineModel<PlaceDraft>("draft", { required: true });
const { location } = defineProps<{ location: Location | null }>();

const router = useRouter();
const { activeCampaign } = storeToRefs(useCampaignStore());
const { data: allLocations } = useAllLocations();
const places = computed(() => allLocations.value ?? []);
const byId = computed(() => new Map(places.value.map((l) => [l.id, l])));

const parentOptions = computed(() => places.value.filter((l) => l.id !== location?.id));

/** The site-tier parent, when this place is itself site-tier: the only shape `is_level` can hold
 *  (`guard_location_room_parent`). Read off the saved parent, since the flag is written straight to the row. */
const levelParent = computed<LocationSummary | null>(() => {
  if (!location?.parent_id || !isSiteType(location.location_type)) return null;
  const parent = byId.value.get(location.parent_id);
  return parent && isSiteType(parent.location_type) ? parent : null;
});

// What a blank climate resolves to: the nearest place above this one that names a climate, else the campaign's.
const inheritedClimateLabel = computed(() => {
  const { climate, sourceId } = climateAt(byId.value, draft.value.selectedParentId, activeCampaign.value?.climate ?? "temperate");
  const from = sourceId ? (byId.value.get(sourceId)?.name ?? "parent place") : "campaign";
  return `As ${from} (${CLIMATE_LABELS[climate]})`;
});

const inheritedTerrainLabel = computed(() => {
  const found = terrainFrom(byId.value, draft.value.selectedParentId);
  if (!found) return "No particular terrain";
  return `As ${byId.value.get(found.sourceId)?.name ?? "parent place"} (${TERRAIN_LABELS[found.terrain]})`;
});

// What a blank ambient theme gives this place, under the parent picked in the form.
const blankThemeDetail = computed(() => describeBlankTheme(draft.value.selectedParentId, byId.value));

const { data: allNpcs } = useNpcs();
const npcOptions = computed(() => (allNpcs.value ?? []).map((n) => ({ id: n.id, name: n.name })));

function createChild(name: string) {
  if (!location) return;
  const query: Record<string, string> = { parent: location.id };
  if (name) query.name = name;
  void router.push({ path: "/locations/new", query });
}

/** This place and everything under it, for the people who are here. */
const npcLocationIds = computed(() => {
  if (!location || !places.value.length) return [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const child of places.value) if (child.parent_id === id) walk(child.id);
  };
  walk(location.id);
  return [...seen];
});
</script>
