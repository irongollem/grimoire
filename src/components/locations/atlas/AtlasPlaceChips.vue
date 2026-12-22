<template>
  <!-- A fragment: the caller's row lays these out, so the desk head and the phone's Read tab share them. -->
  <span
    v-if="showType"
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
</template>

<script setup lang="ts">
/**
 * What kind of place this is and when it belongs: the type chip, a site's readiness, an era the place is out of,
 * and its tags. In the desk head they sit under the name; on the phone the type is folded into the subtitle and
 * the rest open the Read tab, so nothing the desk shows is lost to the narrow screen.
 */
import { computed } from "vue";
import TagChip from "@/components/common/TagChip.vue";
import SiteReadinessMeter from "@/components/locations/site/SiteReadinessMeter.vue";
import { useSiteStructure } from "@/composables/locations/useSiteStructure";
import { IconClock } from "@/lib/icons";
import { isLocationOutOfEra } from "@/lib/locations/era";
import { visibleTags } from "@/lib/locations/tags";
import { isSiteType } from "@/lib/locations/tiers";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS } from "@/types/location.types";
import type { Location } from "@/types/location.types";

const { location, todayYear, showType = true } = defineProps<{ location: Location; todayYear: number; showType?: boolean }>();

const typeColor = computed(() => LOCATION_TYPE_COLORS[location.location_type]);
const shownTags = computed(() => visibleTags(location));

const eraLabel = computed(() => {
  if (!isLocationOutOfEra(location, todayYear)) return null;
  const { era_start, era_end } = location;
  if (era_start && era_end) return `${era_start}–${era_end}`;
  if (era_start) return `From ${era_start}`;
  return era_end ? `Until ${era_end}` : null;
});

const isSite = computed(() => isSiteType(location.location_type));
const { readiness } = useSiteStructure(computed(() => (isSite.value ? location : null)));
</script>
