<template>
  <div class="px-4 pb-4 flex flex-col gap-4">
    <!-- Sigil + player summary -->
    <div class="flex items-start gap-3 pt-1">
      <PlaceNookPicture
        v-if="loc.image_url || loc.book_nook_id"
        :place="loc"
        variant="thumb"
        @lightbox="$emit('lightbox', $event)"
      />
      <p v-if="loc.player_summary" class="text-body text-foreground italic flex-1">
        {{ loc.player_summary }}
      </p>
    </div>

    <!-- A site with a plan gets the composed plan (#868): get_player_visible_site_state
         hands back only the rooms the party has walked. A shared site's own
         picture is still sent whole, and shown below when the DM shared it.
         PlayerSiteMap renders nothing until there is something earned to draw. -->
    <PlayerSiteMap v-if="isSiteType(loc.location_type) && loc.is_map_shared" :site-location-id="loc.id" />

    <!-- Map (suppressed for battle maps and when the DM hasn't shared it) -->
    <div v-if="hasAnyMapLayer(loc) && loc.is_map_shared && !loc.is_battle_map">
      <LocationMap
        :stack="mapStack"
        :pins="playerPins"
        :children="[]"
        :show-hidden-pins="false"
        :compact="!isFullSize"
        :shared-child-ids="sharedChildIds"
        @pin-click="$emit('pin-click', $event)"
        @pin-go="$emit('pin-go', $event)"
        @pin-watch="$emit('pin-watch', $event)"
      />
      <div class="flex items-center justify-between mt-1">
        <p v-if="!playerPins.length" class="text-caption text-muted-foreground italic">
          No pins placed yet.
        </p>
        <span v-else />
        <AppButton
          variant="ghost"
          size="inline-xs"
          :label="isFullSize ? 'Compact' : 'Full size'"
          @click="$emit('toggle-map-size', loc.id)"
        />
      </div>
    </div>

    <!-- Full description (when shared) -->
    <div v-if="loc.is_description_shared && loc.description" class="border-t border-border pt-3">
      <p class="text-label text-muted-foreground mb-1">Description</p>
      <RichTextViewer :content="loc.description" />
    </div>

    <!-- Wares (store / tavern / inn when inventory shared) -->
    <div v-if="isStoreType && loc.is_inventory_shared" class="border-t border-border pt-3">
      <p class="text-label text-muted-foreground mb-2">Wares</p>
      <PlayerStoreWares :location-id="loc.id" />
    </div>

    <!-- Boards hung here (#1064): the projection lists revealed boards only. -->
    <div v-if="boardsHere.length" class="border-t border-border pt-3" data-place-boards>
      <p class="text-label text-muted-foreground mb-2">Notice board</p>
      <PlayerPlaceBoards :boards="boardsHere" />
    </div>

    <!-- Linked NPCs (when shared) -->
    <div v-if="loc.is_npcs_shared" class="border-t border-border pt-3">
      <p class="text-label text-muted-foreground mb-2">People in the Area</p>
      <PlayerPlacePeople v-if="npcs.length" :npcs="npcs" @open="$emit('open-npc', $event)" />
      <p v-else class="text-caption text-muted-foreground italic">No one here yet.</p>
    </div>

    <!-- Roads from here (#1222): only those whose far end the player can name. -->
    <div v-if="roadsHere.length" class="border-t border-border pt-3" data-place-roads>
      <p class="text-label text-muted-foreground mb-2">Roads from here</p>
      <PlayerPlaceRoads :roads="roadsHere" />
    </div>

    <PlayerConnectionsList kind="location" :id="loc.id" />

    <PlayerNotesWidget
      entity-type="location"
      :entity-id="loc.id"
      placeholder="Notes about this place…"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import PlaceNookPicture from "@/components/bookNook/PlaceNookPicture.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import PlayerStoreWares from "@/components/locations/place/PlayerStoreWares.vue";
import PlayerPlaceBoards from "@/components/player/place/PlayerPlaceBoards.vue";
import PlayerPlacePeople from "@/components/player/place/PlayerPlacePeople.vue";
import PlayerPlaceRoads from "@/components/player/place/PlayerPlaceRoads.vue";
import { usePlayerNoticeBoards } from "@/composables/noticeBoards/usePlayerNoticeBoards";
import PlayerNotesWidget from "@/components/player/PlayerNotesWidget.vue";
import PlayerConnectionsList from "@/components/player/people/PlayerConnectionsList.vue";
import LocationMap from "@/components/locations/map/LocationMap.vue";
import PlayerSiteMap from "@/components/player/PlayerSiteMap.vue";
import { usePlayerKnownRoads } from "@/composables/locations/usePlayerKnownRoads";
import { buildMapStack, hasAnyMapLayer } from "@/lib/locations/mapStack";
import { isSiteType } from "@/lib/locations/tiers";
import { STORE_LOCATION_TYPES } from "@/types/location.types";
import type { Location } from "@/types/location.types";
import type { PlayerNpc } from "@/types/npc.types";

const { loc, npcs = [], sharedChildIds, sharedChildren, isFullSize = false } = defineProps<{
  loc: Location;
  npcs?: PlayerNpc[];
  sharedChildIds: Set<string>;
  /** Live shared child locations keyed by id. Used to re-hydrate each pin's
   *  denormalised name/type/image from current data — the stored snapshot in
   *  `map_pins` goes stale when a child's image is later replaced (its old
   *  storage file is deleted), which is what players saw as broken pin images. */
  sharedChildren?: Map<string, Location>;
  isFullSize?: boolean;
}>();

defineEmits<{
  lightbox: [src: string];
  'toggle-map-size': [id: string];
  'pin-click': [childId: string];
  'pin-go': [childId: string];
  'pin-watch': [childId: string];
  'open-npc': [npc: PlayerNpc];
}>();

const { data: noticeBoards } = usePlayerNoticeBoards();
const boardsHere = computed(() => (noticeBoards.value ?? []).filter((b) => b.location_ids.includes(loc.id)));
const roadsHere = usePlayerKnownRoads(() => loc.id);
const isStoreType = computed(() => STORE_LOCATION_TYPES.has(loc.location_type));
const mapStack = computed(() => buildMapStack(loc));
const playerPins = computed(() =>
  (loc.map_pins ?? [])
    .filter((p) => p.visible_to_players)
    .map((p) => {
      // Re-hydrate from live child data when the child is shared; otherwise keep
      // the stored snapshot (the design intent for unshared sub-locations).
      const child = sharedChildren?.get(p.child_location_id);
      return child
        ? {
            ...p,
            child_name: child.name,
            child_type: child.location_type,
            child_image_url: child.image_url ?? null,
          }
        : p;
    }),
);
</script>
