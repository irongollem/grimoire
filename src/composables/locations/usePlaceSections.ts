/**
 * What the details card holds for one place (#1460, design 13, frames 03 and 24): per section whether this kind of
 * place has it, how many it holds and whether it is empty, and the figure beside each tab. The reads are the ones
 * the panels inside the drawers make, so TanStack answers both from one request.
 */
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useCanonHere } from "@/composables/canon/useCanonHere";
import { usePlaceHabitat } from "@/composables/canon/usePlaceHabitat";
import { useConnections } from "@/composables/connections/useConnections";
import { useEncountersByLocations } from "@/composables/encounters/useEncounters";
import { useStoreItems } from "@/composables/items/useStoreItems";
import { useLocationDoors } from "@/composables/locations/useLocationDoors";
import { useLocationPlacements } from "@/composables/locations/useLocationPlacements";
import { useLocationRoads } from "@/composables/locations/useLocationRoads";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useLocationSubtreeIds } from "@/composables/locations/useLocationSubtree";
import { useSiteDoors } from "@/composables/locations/useSiteDoors";
import { useEntityBacklinks } from "@/composables/notes/useEntityBacklinks";
import { useNpcsByLocations } from "@/composables/npcs/useNpcs";
import { useParty } from "@/composables/party/useParty";
import { useLootPlacements } from "@/composables/quests/useQuestFlow";
import { bindableSpaces, childSpaceType, isInteriorType, isSiteType, spaceHeading } from "@/lib/locations/tiers";
import { buildAtlasIndex, childrenOf } from "@/lib/locations/tree";
import { effectiveLocationId } from "@/lib/partyPosition";
import { roadsFrom } from "@/lib/travel/roads";
import { useCampaignStore } from "@/stores/campaign";
import { STORE_LOCATION_TYPES, type Location, type LocationSummary } from "@/types/location.types";
import { placementKind } from "@/types/locationPlacement.types";

export type PlaceSectionId =
  | "inside" | "rooms" | "store" | "people" | "currentlyHere" | "encounters" | "prepared" | "loot"
  | "noticeBoards" | "sort" | "related" | "clues" | "habitat" | "connections" | "mentioned";

export interface PlaceSection {
  id: PlaceSectionId;
  title: string;
  count?: number | string;
  /** Read and found to hold nothing. False while the read is out, so a drawer does not blink away and back. */
  empty: boolean;
  /** What the "Empty:" line offers for an empty section that has a way to add to it here. */
  addLabel?: string;
}

/** An empty section with nothing to add from here is left out; one with `addLabel` folds into the "Empty:" line. */
const listed = (id: PlaceSectionId, title: string, rows: readonly unknown[] | undefined, addLabel?: string): PlaceSection => ({
  id,
  title,
  count: rows?.length,
  empty: rows?.length === 0,
  addLabel,
});

const present = (sections: (PlaceSection | false)[], keepEmpty: readonly PlaceSectionId[] = []): PlaceSection[] =>
  sections.filter((s): s is PlaceSection => !!s && (!s.empty || !!s.addLabel || keepEmpty.includes(s.id)));

/**
 * A tab's sections as its drawers and its "Empty:" line. An empty section with something to add is on the line
 * until the line opens it; one kept for what it says when empty stays a drawer.
 */
export function splitSections(sections: readonly PlaceSection[], openId: string | null | undefined) {
  const folded = (s: PlaceSection) => s.empty && !!s.addLabel && s.id !== openId;
  return { drawers: sections.filter((s) => !folded(s)), emptyLine: sections.filter(folded) };
}

export function usePlaceSections(location: MaybeRefOrGetter<Location>) {
  const campaign = useCampaignStore();
  const place = computed(() => toValue(location));
  const placeId = computed(() => place.value.id);
  const type = computed(() => place.value.location_type);
  const isSite = computed(() => isSiteType(type.value));
  const isInterior = computed(() => isInteriorType(type.value));
  const isStore = computed(() => STORE_LOCATION_TYPES.has(type.value));
  /** Roads, the places at their ends and the party are read from the open campaign, so only its places have them. */
  const hasRoads = computed(
    () => !isInterior.value && place.value.campaign_id !== null && place.value.campaign_id === campaign.activeCampaignId,
  );

  const { data: allLocations } = useAllLocations();
  const index = computed(() => buildAtlasIndex(allLocations.value ?? []));
  const children = computed(() => childrenOf(index.value, placeId.value));
  const rooms = computed(() => children.value.filter((c) => isInteriorType(c.location_type)));
  /** On a site the rooms have a panel of their own, so "Inside" holds the rest. */
  const inside = computed(() =>
    isSite.value ? children.value.filter((c) => !isInteriorType(c.location_type)) : children.value,
  );
  /** A site's own spaces; for a room, its siblings and itself (the ways out between them are one list). */
  const spaces = computed(() => {
    if (isSite.value) return bindableSpaces(children.value);
    const parentId = place.value.parent_id;
    return isInterior.value && parentId ? bindableSpaces(childrenOf(index.value, parentId)) : [];
  });
  /** The place this list's ways lead out into (#1468): a room's parent, or the site itself. */
  const siteName = computed(() =>
    isInterior.value ? index.value.byId.get(place.value.parent_id ?? "")?.name : place.value.name,
  );
  const related = computed<LocationSummary[]>(() =>
    isInterior.value
      ? []
      : place.value.related_location_ids.flatMap((id) => index.value.byId.get(id) ?? []),
  );

  const subtreeIds = useLocationSubtreeIds(placeId);
  const { data: people } = useNpcsByLocations(subtreeIds);
  const { data: subtreeEncounters } = useEncountersByLocations(subtreeIds);
  const encounters = computed(() => subtreeEncounters.value?.filter((e) => e.location_id === placeId.value));

  const { data: party } = useParty();
  const members = computed(() =>
    (party.value ?? []).filter(
      (m) => effectiveLocationId(m, campaign.activeCampaign?.current_location_id ?? null) === placeId.value,
    ),
  );

  const { data: storeItems } = useStoreItems(computed(() => (isStore.value ? placeId.value : undefined)));
  const { data: placements } = useLocationPlacements(placeId);
  const boards = computed(() => placements.value?.filter((p) => placementKind(p) === "notice_board"));
  const prepared = computed(() => placements.value?.filter((p) => placementKind(p) !== "notice_board"));
  const { data: loot } = useLootPlacements({ locationId: placeId });

  /** Still homed on this very place, waiting for one of its children. */
  const unsorted = computed(
    () =>
      (people.value?.filter((n) => n.location_id === placeId.value).length ?? 0) + (encounters.value?.length ?? 0),
  );

  const { doors: roomDoors } = useLocationDoors(computed(() => (isInterior.value ? placeId.value : "")));
  const { data: siteDoors } = useSiteDoors(computed(() => spaces.value.map((s) => s.id)));
  const roads = useLocationRoads();
  const roadCount = computed(() => (hasRoads.value ? roadsFrom(placeId.value, roads.data.value ?? []).length : 0));
  const wayCount = computed(() => {
    if (isInterior.value) return roomDoors.value.length;
    return isSite.value ? (siteDoors.value?.length ?? 0) : 0;
  });

  const { data: canon } = useCanonHere("location", placeId);
  const { match: habitat, ownTable } = usePlaceHabitat(placeId);
  const { data: connections } = useConnections("location", placeId);
  const { data: backlinks } = useEntityBacklinks(placeId);
  const clueCount = computed(() => (canon.value ? canon.value.clues.length + canon.value.passages.length : undefined));

  const hereSections = computed(() =>
    present([
      // Empty, it is a link to the new-place form rather than a drawer (PlaceHereTab). A site adds rooms and a
      // room holds nothing, so neither is offered it.
      listed("inside", `Inside ${place.value.name}`, allLocations.value && inside.value,
        isSite.value || isInterior.value ? undefined : "add a place inside"),
      isSite.value && listed("rooms", spaceHeading(type.value), allLocations.value && rooms.value,
        childSpaceType(type.value) === "grounds" ? "add grounds" : "add a room"),
      isStore.value && listed("store", "Store", storeItems.value, "add wares"),
      listed("people", "People in the area", people.value),
      listed("currentlyHere", "Currently here", party.value && members.value),
      listed("encounters", "Encounters here", encounters.value),
      listed("prepared", "Prepared here", prepared.value, "prepare something"),
      // Dropped loot is a chat message, so a place of no campaign has nowhere for it to land.
      !!place.value.campaign_id && listed("loot", "Loot", loot.value, "add loot"),
      listed("noticeBoards", "Notice boards", boards.value, "add a notice board"),
      !!allLocations.value && children.value.length > 0 && {
        id: "sort",
        title: `Sort into ${spaceHeading(type.value).toLowerCase()}`,
        count: unsorted.value ? `${unsorted.value} to sort` : undefined,
        empty: false,
      },
    ]),
  );

  const loreSections = computed(() =>
    present(
      [
        { id: "clues", title: "Clues", count: clueCount.value, empty: !clueCount.value },
        {
          id: "habitat",
          title: "Habitat",
          count: habitat.value?.name,
          empty: !habitat.value && !ownTable.value,
        },
        listed("connections", "Connections", connections.value, "add a connection"),
        listed("mentioned", "Mentioned in", backlinks.value),
      ],
      // "Not mentioned anywhere yet" is an answer, and there is nothing to add.
      ["mentioned"],
    ),
  );

  const tabCounts = computed(() => ({
    here: (isSite.value ? rooms.value.length : inside.value.length) || undefined,
    travel: wayCount.value + roadCount.value || undefined,
    lore: (clueCount.value ?? 0) + (connections.value?.length ?? 0) + (backlinks.value?.length ?? 0) || undefined,
  }));

  return {
    index,
    inside,
    spaces, siteName,
    related,
    people,
    encounters,
    members,
    loot,
    hasRoads,
    isSite,
    isInterior,
    wayCount,
    roadCount,
    hereSections,
    loreSections,
    tabCounts,
  };
}
