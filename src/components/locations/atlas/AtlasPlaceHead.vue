<template>
  <header class="@container flex flex-col gap-2">
    <!--
      Every ancestor is a target, so climbing is one click. One line that scrolls sideways: a wrapping trail would
      change the head's height from place to place.
    -->
    <div class="flex items-center gap-2">
      <nav class="atlas-trail flex h-5 min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap" aria-label="Ancestors">
        <template v-for="(step, i) in trail" :key="step.id">
          <AppButton variant="ghost" size="inline-xs" class="max-w-40 shrink-0 truncate" :label="step.name" @click="emit('select', step.id)" />
          <IconChevronRight v-if="i < trail.length - 1" class="h-3 w-3 shrink-0 text-muted-foreground/50" />
        </template>
      </nav>
      <!-- Widening and folding belong to the floating card; below lg it is the page itself. -->
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="max-lg:hidden"
        :icon="IconMaximize"
        :active="store.atlasDetailsWide"
        :aria-label="store.atlasDetailsWide ? 'Narrow the card' : 'Widen the card'"
        @click="store.atlasDetailsWide = !store.atlasDetailsWide"
      />
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="max-lg:hidden"
        :icon="IconChevronRight"
        aria-label="Fold the details"
        @click="store.atlasDetailsOpen = false"
      />
    </div>

    <div class="flex gap-3">
      <AtlasPictureSquare :art="art" />
      <div class="min-w-0 flex-1">
        <h2 class="break-words text-heading font-bold text-foreground">{{ location.name || "Unnamed Location" }}</h2>
        <p v-if="levelsSuffix" class="text-caption text-muted-foreground">{{ levelsSuffix }}</p>
        <div class="mt-1 flex flex-wrap items-center gap-1.5">
          <span
            class="rounded px-1.5 py-0.5 text-label font-bold"
            :style="{ backgroundColor: typeColor + '22', color: typeColor }"
          >{{ LOCATION_TYPE_LABELS[location.location_type] }}</span>
          <!-- On a phone the five chips are a prep checklist for a desk (4 Oct 2026), so they are not shown. -->
          <SiteReadinessMeter v-if="isSite" inline class="max-sm:hidden" :readiness="readiness" />
          <span v-if="eraLabel" class="flex items-center gap-1 text-caption italic text-muted-foreground">
            <IconClock class="h-3 w-3 shrink-0" />{{ eraLabel }}
          </span>
          <!-- A `tavern` tag beside a Tavern chip says nothing twice. -->
          <TagChip v-for="tag in shownTags" :key="tag">{{ tag }}</TagChip>
          <!-- Staged here or in one of its rooms, not on a deeper level; silent at zero. -->
          <span v-if="stagedQuestCount > 0" class="flex items-center gap-1 text-caption text-muted-foreground">
            <IconQuest class="h-3 w-3 shrink-0" aria-hidden="true" />
            {{ stagedQuestCount }} quest{{ stagedQuestCount === 1 ? "" : "s" }} staged here
          </span>
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <!-- Reveal sits beside Details because revealing is not editing: a DM does it mid-session. -->
      <LocationRevealControl :location="location" />
      <PresentControl kind="location" :id="location.id" size="sm" start-label="Present" />
      <!-- Keeps playing after the DM picks another place (`useAmbiencePlayback`); the tooltip names the scene. -->
      <AppButton
        v-if="ambienceTarget"
        variant="outline"
        size="sm"
        :icon="previewing ? IconStop : IconMusicNote"
        :active="previewing"
        :aria-label="previewing ? 'Stop ambience' : 'Play ambience'"
        :tooltip="previewTooltip"
        @click="toggleAmbience"
      />
      <AppButton variant="outline" size="sm" :icon="IconEdit" label="Details" @click="openEdit" />
    </div>
  </header>
</template>

<script setup lang="ts">
/**
 * The head of the details card (design 13, frames 03 and 13): the way up, the picture, the name and type, what is
 * staged here, and Reveal, Present, ambience and Details. Explore is in the map bar, not here.
 */
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import TagChip from "@/components/common/TagChip.vue";
import AtlasPictureSquare from "@/components/locations/atlas/AtlasPictureSquare.vue";
import LocationRevealControl from "@/components/locations/place/LocationRevealControl.vue";
import SiteReadinessMeter from "@/components/locations/site/SiteReadinessMeter.vue";
import PresentControl from "@/components/moments/presented/PresentControl.vue";
import { useAmbiencePlayback } from "@/composables/locations/useAmbiencePlayback";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { usePlaceArt } from "@/composables/locations/usePlaceArt";
import { useSiteStructure } from "@/composables/locations/useSiteStructure";
import { useBeatsStagedAt } from "@/composables/quests/useBeatsStagedAt";
import { IconChevronRight, IconClock, IconEdit, IconMaximize, IconMusicNote, IconQuest, IconStop } from "@/lib/icons";
import { resolveInheritedTheme } from "@/lib/locations/ambience";
import { isLocationOutOfEra } from "@/lib/locations/era";
import { levelsOf } from "@/lib/locations/levels";
import { visibleTags } from "@/lib/locations/tags";
import { isInteriorType, isSiteType } from "@/lib/locations/tiers";
import { ancestorPath, childrenOf } from "@/lib/locations/tree";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS } from "@/types/location.types";
import type { Location } from "@/types/location.types";

const { index, location, todayYear } = defineProps<{ index: AtlasIndex; location: Location; todayYear: number }>();
const emit = defineEmits<{ select: [id: string] }>();

const store = useLocationsUiStore();
const trail = computed(() => ancestorPath(index, location.id).slice(0, -1));
const typeColor = computed(() => LOCATION_TYPE_COLORS[location.location_type]);
const shownTags = computed(() => visibleTags(location));

/** The site itself is level 1, so a stack of N child sites reads as N + 1 levels. */
const levelsSuffix = computed(() => {
  const info = levelsOf(index, location);
  return info && info.container.id === location.id ? `${info.levels.length} levels` : null;
});

const eraLabel = computed(() => {
  if (!isLocationOutOfEra(location, todayYear)) return null;
  const { era_start, era_end } = location;
  if (era_start && era_end) return `${era_start}–${era_end}`;
  if (era_start) return `From ${era_start}`;
  return era_end ? `Until ${era_end}` : null;
});

const isSite = computed(() => isSiteType(location.location_type));
const { readiness } = useSiteStructure(computed(() => (isSite.value ? location : null)));

const questSpaceIds = computed(() => [
  location.id,
  ...childrenOf(index, location.id)
    .filter((c) => isInteriorType(c.location_type))
    .map((c) => c.id),
]);
const { data: stagedBeats } = useBeatsStagedAt(questSpaceIds);
const stagedQuestCount = computed(() => new Set((stagedBeats.value ?? []).map((b) => b.quest_id)).size);

// A place with no theme of its own plays what the party would hear there (#868). Offered only when the
// soundboard has something that answers it, so the button never does nothing.
const ambience = useAmbiencePlayback();
const ambienceTarget = computed(() => {
  const { theme, from } = resolveInheritedTheme(location.id, index.byId);
  if (!theme || !from || ambience.targetFor(theme) === null) return null;
  return { theme, from };
});
const previewing = computed(() => !!ambienceTarget.value && ambience.isPlaying(ambienceTarget.value.from.id));
const previewTooltip = computed(() => {
  const target = ambienceTarget.value;
  if (!target) return undefined;
  const verb = previewing.value ? "Stop ambience" : "Play ambience";
  return target.from.id === location.id ? `${verb}: ${target.theme}` : `${verb}: ${target.theme} (from ${target.from.name})`;
});
function toggleAmbience() {
  const target = ambienceTarget.value;
  if (!target) return;
  if (previewing.value) ambience.stop();
  else ambience.play({ themeOwnerId: target.from.id, theme: target.theme, label: location.name });
}

const route = useRoute();
const router = useRouter();
function openEdit() {
  void router.push({ query: { ...route.query, edit: "true" } });
}

const { mutate: updateLocation } = useUpdateLocation();
const art = usePlaceArt({
  location: () => location,
  imageUrl: () => location.image_url,
  name: () => location.name,
  type: () => location.location_type,
  description: () => location.description,
  save: (placeId, url) => {
    if (placeId) updateLocation({ id: placeId, update: { image_url: url } });
  },
});
</script>

<style scoped>
/* A scrollbar inside a breadcrumb reads as chrome and steals height. */
.atlas-trail {
  scrollbar-width: none;
}
.atlas-trail::-webkit-scrollbar {
  display: none;
}
</style>
