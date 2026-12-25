import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { useLocationBattleSurface } from "@/composables/encounters/useEncounterRoom";
import { usePartySight } from "@/composables/encounters/usePartySight";
import { useAllLocations, useLocations } from "@/composables/locations/useLocations";
import { usePartyTokenSizes, useExploreParty } from "@/composables/locations/useExploreParty";
import { useDoorStateForSite, useLocationStateForRooms } from "@/composables/locations/useLocationState";
import { useMapDoors } from "@/composables/locations/useMapDoors";
import { useMapMemory } from "@/composables/locations/useMapMemory";
import { useRememberSight } from "@/composables/locations/useRememberSight";
import { useSiteDoors } from "@/composables/locations/useSiteDoors";
import { shownCells } from "@/lib/battlemap/partySight";
import { roomCellIndex, roomUnder, type ExploreFrame } from "@/lib/locations/explore";
import { entranceBattleCells, roomBattleCells, standableCells } from "@/lib/locations/exploreSeating";
import { buildMapStack, hasAnyMapLayer } from "@/lib/locations/mapStack";
import { buildDmFogPlan } from "@/lib/locations/siteFog";
import { partyRoomInSite, siteReachability } from "@/lib/locations/siteRun";
import { bindableSpaces, isInteriorType } from "@/lib/locations/tiers";
import { compareSiblings } from "@/lib/locations/tree";
import { useTracingSite } from "@/aiTable/composables/useTracingSite";
import { onlookerTokens, seatBeside, seatOnlookers } from "@/aiTable/lib/onlookers";
import type { SceneNpc } from "@/aiTable/composables/useTableScene";
import { goTarget, siteOf } from "@/aiTable/public/placeMap";
import type { ExploreCell } from "@/rules/explore/explorePositions";
import { useCampaignStore } from "@/stores/campaign";
import type { CellKey } from "@/types/dungeonMap.types";
import type { Location } from "@/types/location.types";
import type { PartyMember } from "@/types/party.types";

/**
 * The map above the story while the party is exploring (Solo Table frame 03): the map the story's place is on, the
 * played character's token on it, and what that character has seen. The story moves the party (the server writes
 * `current_location_id` and seats the party in `campaigns.explore_party` at the move, as the Narrator makes it, not when the turn is kept), so the token is read from
 * there; nothing here writes the place or the doors. What the character sees is
 * remembered in the map's memory, as on the DM's exploring screen: a place seen once stays seen.
 */
export function useSoloPlaceMap(input: {
  placeId: MaybeRefOrGetter<string | null>;
  member: MaybeRefOrGetter<PartyMember>;
  /** The rest of the party who sit at the table: seated and drawn around the played character, never moved by the player. */
  party?: MaybeRefOrGetter<readonly PartyMember[]>;
  /** The people at the place: drawn as read-only tokens in the party's room. */
  here?: MaybeRefOrGetter<readonly SceneNpc[]>;
  busy: MaybeRefOrGetter<boolean>;
  onGo: (place: { id: string; name: string }) => void;
}) {
  const campaign = useCampaignStore();

  // ── Which map: the place's own, else the site that traces it as a room ───────────────
  const { data: all } = useAllLocations();
  const byId = computed(() => new Map((all.value ?? []).map((l) => [l.id, l])));
  /** Null until the places have loaded: the page must not hide the box on a guess. */
  const { tracedIn } = useTracingSite(() => toValue(input.placeId));
  const siteId = computed(() => (all.value && tracedIn.value ? siteOf(toValue(input.placeId), byId.value, tracedIn.value) : null));
  const hasMap = computed(() => (all.value && tracedIn.value ? siteId.value !== null : null));
  const siteRef = computed(() => siteId.value ?? "");
  const site = computed(() => (siteId.value ? (byId.value.get(siteId.value) ?? null) : null));

  // ── The site's rooms, doors and where the party stands in them ────────────
  const { data: children } = useLocations(computed<string | null>(() => siteRef.value));
  const rooms = computed<Location[]>(() => (children.value ?? []).filter((l) => isInteriorType(l.location_type)).sort(compareSiblings));
  const roomIds = computed(() => rooms.value.map((r) => r.id));
  const spaces = computed(() => bindableSpaces(children.value ?? []));
  const { surface, zoneGround, regions: regionRows } = useLocationBattleSurface(siteRef);
  const regions = computed(() => regionRows.value ?? []);
  const doorsQuery = useSiteDoors(roomIds);
  const doors = computed(() => doorsQuery.data.value ?? []);
  const { stateOf: doorStateOf } = useDoorStateForSite(siteRef);
  const { stateOf } = useLocationStateForRooms(roomIds);

  const currentRoomId = computed(() => partyRoomInSite(toValue(input.placeId), roomIds.value));
  const reachable = computed(() => {
    const unlocked = new Set(doors.value.filter((d) => doorStateOf(d.id, "unlocked")?.value === true).map((d) => d.id));
    return siteReachability(currentRoomId.value, doors.value, unlocked);
  });

  /** A click on a room: the story is told only when the rules allow it, and the map itself never moves the party. */
  function chooseRoom(roomId: string | null) {
    const target = goTarget({ busy: toValue(input.busy), currentRoomId: currentRoomId.value, clickedRoomId: roomId, reachable: reachable.value });
    const room = target === null ? undefined : rooms.value.find((r) => r.id === target);
    if (room) input.onGo({ id: room.id, name: room.name });
  }

  // ── The character's token: where the party stands, as the campaign keeps it ─
  // One source of truth with the DM's exploring screen: `campaigns.explore_party`. A kept turn in which the Narrator
  // moved the party seats it in the room on the server (`partyMoveIo.ts`), so the token follows that; this only seats
  // a character the campaign has no square for yet, and writes the player's own moves inside the room.
  const member = computed(() => toValue(input.member));
  // The played character first: `tokens[0]` is theirs, the only one the player may move.
  const sitting = computed(() => [member.value, ...(input.party ? toValue(input.party) : [])]);
  const sizeOf = usePartyTokenSizes(() => sitting.value);
  const frame = ref<ExploreFrame | null>(null);
  const roomCells = computed(() => (surface.value ? roomBattleCells(regions.value, surface.value.calibration) : null));
  /** Where in each room somebody can be stood. */
  const seatCells = computed(() => (roomCells.value ? standableCells(roomCells.value, zoneGround.value.impassable) : null));
  const roomIndex = computed(() => (surface.value ? roomCellIndex(regions.value, surface.value.calibration) : new Map<CellKey, string>()));
  const { tokens, place } = useExploreParty({
    siteId: siteRef,
    members: () => (surface.value && siteRef.value !== "" ? sitting.value : undefined),
    roomCells: seatCells,
    roomOrder: roomIds,
    partyRoomId: currentRoomId,
    entranceCells: computed(() => (surface.value ? entranceBattleCells(regions.value, surface.value.calibration) : [])),
    frame,
    sizeOf,
  });
  const selectedId = computed(() => tokens.value[0]?.instance_id ?? null);

  // The people at the place stand in the party's room on the squares the party leaves free. Not stored: worked out
  // afresh from who is here, in a stable order, so nothing about them can disagree with the DM's own screen.
  // In a traced room they stand in it; anywhere else on a map of the party's own place (no room to stand in) they stand
  // on the free squares beside the party, so a character at the place is always drawn.
  const onlookers = computed(() => {
    const npcs = input.here ? toValue(input.here) : [];
    if (npcs.length === 0) return [];
    const ids = npcs.map((n) => n.id);
    const cells = currentRoomId.value === null ? undefined : seatCells.value?.get(currentRoomId.value);
    if (cells) return onlookerTokens(npcs, seatOnlookers({ ids, roomCells: cells, standing: tokens.value }));
    const own = surface.value && siteId.value !== null && siteId.value === toValue(input.placeId);
    if (!own || !frame.value) return [];
    return onlookerTokens(npcs, seatBeside({ ids, standing: tokens.value, bounds: frame.value, solid: [...(surface.value?.live?.solid ?? []), ...zoneGround.value.impassable] }));
  });

  /** The map handed a move: inside the current room (or open ground) the token goes there; another room is the story's to take. */
  function onMove(moved: Record<string, ExploreCell>) {
    if (toValue(input.busy)) return;
    const to = Object.hasOwn(moved, member.value.id) ? moved[member.value.id] : undefined;
    if (!to) return;
    const footprint = tokens.value[0]?.footprint ?? 1;
    const under = roomUnder(to, footprint, roomIndex.value);
    if (under !== null && under !== currentRoomId.value) {
      chooseRoom(under);
      return;
    }
    place({ [member.value.id]: to });
  }

  // ── What the character has seen: memory plus what is in view now ──────────
  const grid = computed(() => (frame.value ? { cols: Math.ceil(frame.value.across), rows: Math.ceil(frame.value.down) } : null));
  const { doorStates } = useMapDoors(() => campaign.activeCampaignId, () => siteId.value);
  const { sight } = usePartySight({ live: () => surface.value?.live ?? null, doorStates, zones: [], tokens, grid });
  const mapMemory = useMapMemory(() => campaign.activeCampaignId, () => siteId.value);
  useRememberSight({ memory: mapMemory, sight, enabled: () => !!campaign.activeCampaignId && siteId.value !== null });
  const fogMask = computed(() => shownCells(mapMemory.memory.value, sight.value));

  const roomLabels = computed(() =>
    rooms.value.flatMap((r) => {
      const cells = roomCells.value?.get(r.id);
      return cells ? [{ id: r.id, name: r.name, cells }] : [];
    }),
  );

  // ── The plan, for a site whose grid is not lined up yet ───────────────────
  const planShown = computed(() => !surface.value && site.value !== null && hasAnyMapLayer(site.value));
  const mapStack = computed(() => buildMapStack(site.value));
  const fogGlimpsed = computed(
    () =>
      buildDmFogPlan(
        regions.value,
        rooms.value,
        (id) => stateOf(id, "explored")?.value === true,
        (id) => stateOf(id, "cleared")?.value === true,
        (id) => stateOf(id, "looted")?.value === true,
      ).glimpsed,
  );

  return {
    hasMap,
    site,
    surface,
    zoneGround,
    planShown,
    mapStack,
    regions,
    spaces,
    currentRoomId,
    reachable,
    fogGlimpsed,
    tokens,
    onlookers,
    selectedId,
    roomLabels,
    fogMask,
    sight,
    doorStates,
    frame,
    onMove,
    chooseRoom,
  };
}
