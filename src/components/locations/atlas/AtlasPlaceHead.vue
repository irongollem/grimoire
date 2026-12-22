<template>
  <AtlasPlaceHeadLayout :index="index" :place-id="location.id" :name="location.name" :compact="compact" @select="emit('select', $event)">
    <template #picture><AtlasPictureSquare :art="art" :compact="compact" /></template>
    <template #subtitle>
      <AtlasPlaceSubtitle :index="index" :location="location" :levels="levelsCount" :quest-count="stagedQuestCount" @select="emit('select', $event)" />
    </template>
    <template #meta>
      <p v-if="levelsCount !== null" class="text-caption text-muted-foreground">{{ levelsCount }} levels</p>
      <div class="mt-1 flex flex-wrap items-center gap-1.5">
        <AtlasPlaceChips :location="location" :today-year="todayYear" />
        <!-- Staged here or in one of its rooms, not on a deeper level; silent at zero. -->
        <span v-if="stagedQuestCount > 0" class="flex items-center gap-1 text-caption text-muted-foreground">
          <IconQuest class="h-3 w-3 shrink-0" aria-hidden="true" />
          {{ stagedQuestCount }} quest{{ stagedQuestCount === 1 ? "" : "s" }} staged here
        </span>
      </div>
    </template>
    <!-- A room with a fight staged in it leads with it (frame 28); the same dialog the room card on the desk opens. -->
    <template #lead>
      <div v-if="roomFight.stagedFight.value" class="flex items-center gap-2">
        <AppButton
          variant="live"
          size="md"
          :icon="IconEncounter"
          label="Fight here"
          :tooltip="`Run ${roomFight.stagedFight.value.name}`"
          @click="roomFight.setupFightId.value = roomFight.stagedFight.value.id"
        />
        <FightSetupDialog :encounter-id="roomFight.setupFightId.value" @close="roomFight.setupFightId.value = null" />
      </div>
    </template>
    <template #actions>
      <!-- Reveal sits beside Details because revealing is not editing: a DM does it mid-session. -->
      <LocationRevealControl :location="location" />
      <PresentControl
        kind="location"
        :id="location.id"
        :size="compact ? 'md' : 'sm'"
        start-label="Present"
        :class="compact ? 'max-w-52 min-w-0 flex-1 [&>button]:w-full' : ''"
      />
      <!-- Keeps playing after the DM picks another place (`useAmbiencePlayback`); the tooltip names the scene. -->
      <AppButton
        v-if="ambienceTarget"
        variant="outline"
        :size="compact ? 'icon-sm' : 'sm'"
        :icon="previewing ? IconStop : IconMusicNote"
        :active="previewing"
        :aria-label="previewing ? 'Stop ambience' : 'Play ambience'"
        :tooltip="previewTooltip"
        @click="toggleAmbience"
      />
      <AppButton v-if="compact" variant="outline" size="icon-sm" :icon="IconEdit" aria-label="Details" @click="openEdit" />
      <AppButton v-else variant="outline" size="sm" :icon="IconEdit" label="Details" @click="openEdit" />
    </template>
  </AtlasPlaceHeadLayout>
</template>

<script setup lang="ts">
/**
 * The head of the details card (design 13, frames 03 and 13): the way up, the picture, the name and type, what is
 * staged here, and Reveal, Present, ambience and Details. Explore is in the map bar, not here.
 */
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AtlasPictureSquare from "@/components/locations/atlas/AtlasPictureSquare.vue";
import AtlasPlaceChips from "@/components/locations/atlas/AtlasPlaceChips.vue";
import AtlasPlaceHeadLayout from "@/components/locations/atlas/AtlasPlaceHeadLayout.vue";
import AtlasPlaceSubtitle from "@/components/locations/atlas/AtlasPlaceSubtitle.vue";
import FightSetupDialog from "@/components/encounters/FightSetupDialog.vue";
import LocationRevealControl from "@/components/locations/place/LocationRevealControl.vue";
import PresentControl from "@/components/moments/presented/PresentControl.vue";
import { useAmbiencePlayback } from "@/composables/locations/useAmbiencePlayback";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { usePlaceArt } from "@/composables/locations/usePlaceArt";
import { useRoomFight } from "@/composables/locations/useRoomFight";
import { useBeatsStagedAt } from "@/composables/quests/useBeatsStagedAt";
import { IconEdit, IconEncounter, IconMusicNote, IconQuest, IconStop } from "@/lib/icons";
import { resolveInheritedTheme } from "@/lib/locations/ambience";
import { levelsOf } from "@/lib/locations/levels";
import { isInteriorType } from "@/lib/locations/tiers";
import { childrenOf } from "@/lib/locations/tree";
import type { AtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

const { index, location, todayYear, compact = false } = defineProps<{
  index: AtlasIndex;
  location: Location;
  todayYear: number;
  /** The phone sheet's head: the same actions in one small row (frames 17 and 18). */
  compact?: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();

/** The site itself is level 1, so a stack of N child sites reads as N + 1 levels. */
const levelsCount = computed(() => {
  const info = levelsOf(index, location);
  return info && info.container.id === location.id ? info.levels.length : null;
});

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

// Only a room stages a fight of its own here; for any other place the query asks for nothing.
const roomFight = useRoomFight(() => (isInteriorType(location.location_type) ? location.id : null));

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
