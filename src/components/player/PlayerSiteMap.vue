<template>
  <section v-if="canShow" class="rounded-lg border border-border bg-card overflow-hidden">
    <div class="px-3 py-2 border-b border-border bg-muted/20 flex items-center gap-2">
      <span class="text-label-lg font-semibold text-muted-foreground">Map</span>
      <span class="ml-auto rounded-full bg-muted px-2 py-0.5 text-label font-semibold text-muted-foreground">
        {{ roomsLabel }} · {{ waysLabel }}
      </span>
    </div>
    <div class="p-3 flex flex-col gap-3">
      <PlayerSitePlan v-if="plan" :plan="plan" />
      <PlayerSiteRooms :rooms="rooms" />
      <p class="text-caption text-muted-foreground italic">Only what the party has walked is drawn.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * The player's own record of a site: a plan composed entirely from what the
 * party has explored or glimpsed (#868 story S9, frame 16 of `atlas/Sites &
 * Cartographer.html`). Renders nothing when the site has no shared map, or
 * nothing has been explored yet — a heading over an empty box would
 * announce "there is more here" before the party found it, exactly the
 * spoiler `get_player_visible_site_state` was written to avoid.
 *
 * No image, no calibration, no pan/zoom frame: the RPC now returns cell
 * geometry directly (`usePlayerVisibleSiteState`'s `PlayerSitePlan`), so
 * there is nothing left to anchor an `<img>`-based overlay to, and drawing
 * one at all would be the "one honest limit" frame 16 exists to close — a
 * signed image URL that still contained every room and door regardless of
 * what the party had found. `PlayerSitePlan.vue` renders the SVG; this
 * component stays the card shell plus the room list, which is the
 * accessible textual record of the same facts (#828: the list renders even
 * when nothing draws, so it stays a sibling of the plan rather than
 * content nested inside it).
 */
import { computed } from "vue";
import PlayerSitePlan from "@/components/player/PlayerSitePlan.vue";
import PlayerSiteRooms from "@/components/player/place/PlayerSiteRooms.vue";
import { usePlayerVisibleLocation } from "@/composables/locations/useLocations";
import { usePlayerSiteRooms } from "@/composables/locations/usePlayerSiteRooms";

const { siteLocationId } = defineProps<{ siteLocationId: string }>();

const { data: site } = usePlayerVisibleLocation(computed(() => siteLocationId));
const { plan, rooms, roomsLabel, waysLabel } = usePlayerSiteRooms(() => site.value);
const canShow = computed(() => rooms.value.length > 0);
</script>
