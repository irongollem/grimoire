/**
 * What a player's details card has for one place (#1460). Every list and count here comes from a player projection,
 * filtered by the server; a tab is offered only when one of its lists has something in it, so nothing on the card
 * says that more is being kept back.
 */
import { computed } from "vue";
import type { TabItem } from "@/components/common/controls/TabBar.vue";
import { isBlankNote } from "@/composables/notes/useMyEntityNote";
import { useEntityNotes } from "@/composables/notes/useEntityNotes";
import { usePlayerConnections } from "@/composables/connections/usePlayerConnections";
import { usePlayerKnownRoads } from "@/composables/locations/usePlayerKnownRoads";
import { usePlayerSiteRooms } from "@/composables/locations/usePlayerSiteRooms";
import { useSharedNpcsByLocations } from "@/composables/npcs/useNpcs";
import { usePlayerNoticeBoards } from "@/composables/noticeBoards/usePlayerNoticeBoards";
import { usePlaceNook } from "@/composables/bookNook/usePlaceNook";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { childrenOf, type AtlasIndex } from "@/lib/locations/tree";
import { STORE_LOCATION_TYPES, type Location } from "@/types/location.types";
import type { PlaceTab } from "@/stores/ui/locations";

export function usePlayerPlaceSections(
  location: () => Location,
  index: () => AtlasIndex,
  /** The player pressed "My note": Read holds the editor even with nothing written yet. */
  noteOpen: () => boolean,
) {
  const { nook } = usePlaceNook(computed(() => location()));
  const { shownArt } = useHideAiArt();
  const hasPicture = computed(() => !!nook.value || !!shownArt(location().image_url));
  const hasDescription = computed(() => location().is_description_shared && !isBlankNote(location().description));
  const { data: notes } = useEntityNotes("location", () => location().id);
  const hasNotes = computed(() => noteOpen() || !!notes.value?.length);

  const site = usePlayerSiteRooms(location);
  // A walked room is listed once, under the rooms, even when it is also a place revealed to them.
  const places = computed(() => {
    const walked = new Set(site.rooms.value.map((r) => r.spaceLocationId));
    return childrenOf(index(), location().id).filter((p) => !walked.has(p.id));
  });
  const hasWares = computed(() => STORE_LOCATION_TYPES.has(location().location_type) && location().is_inventory_shared);
  const { data: sharedNpcs } = useSharedNpcsByLocations(
    computed(() => (location().is_npcs_shared ? [location().id] : [])),
  );
  const npcs = computed(() =>
    location().is_npcs_shared ? (sharedNpcs.value ?? []).filter((n) => n.location_id === location().id) : [],
  );
  const { data: allBoards } = usePlayerNoticeBoards();
  const boards = computed(() => (allBoards.value ?? []).filter((b) => b.location_ids.includes(location().id)));

  const roads = usePlayerKnownRoads(() => location().id);
  const connections = usePlayerConnections("location", () => location().id);

  const tabs = computed<TabItem<PlaceTab>[]>(() => {
    const out: TabItem<PlaceTab>[] = [];
    if (hasPicture.value || location().player_summary || hasDescription.value || hasNotes.value) {
      out.push({ id: "read", label: "Read" });
    }
    if (places.value.length || site.rooms.value.length || hasWares.value || npcs.value.length || boards.value.length) {
      out.push({ id: "here", label: "Here", count: places.value.length + site.rooms.value.length });
    }
    const known = connections.data.value?.length ?? 0;
    // A failed read keeps the tab, so the list can say it could not be read.
    if (roads.value.length || known || connections.isError.value) {
      out.push({ id: "travel", label: "Travel", count: roads.value.length + known });
    }
    return out;
  });

  return { tabs, hasPicture, hasDescription, hasNotes, places, site, hasWares, npcs, boards, roads };
}
