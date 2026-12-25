<template>
  <div v-if="!site" class="flex h-full items-center justify-center"><LoadingSpinner /></div>
  <PlayShell v-else left-label="The party and rooms" right-label="The room ahead">
    <template #bar>
      <header class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2">
        <AppButton variant="ghost" size="sm" :icon="IconChevronLeft" label="Atlas" data-testid="explore-back" @click="backToAtlas" />
        <h1 class="max-w-[16rem] truncate text-heading-sm font-bold text-foreground">{{ site.name }}</h1>
        <span class="rounded-full border border-tone-caution/40 bg-tone-caution/10 px-3 py-1 text-label-lg font-semibold text-ink-caution">Exploring</span>
        <ManualHelpLink page="sites-maps-rooms-running-a-dungeon" />
        <ChatButton />

        <div class="ml-auto flex flex-wrap items-center gap-2">
          <div v-if="site.book_nook_id" class="flex items-center gap-2" data-testid="explore-table-shows">
            <span class="text-eyebrow text-muted-foreground">On the table</span>
            <SegmentedControl
              :model-value="tableShows ?? 'map'"
              :options="TABLE_SHOWS_OPTIONS"
              size="sm"
              :disabled="savingTableShows"
              @update:model-value="onTableShows"
            />
          </div>
          <AppButton
            variant="outline"
            size="sm"
            :icon="IconMonitor"
            label="Table screen"
            tooltip="Open the table screen in a new window (for a second monitor)"
            data-testid="explore-table-screen"
            @click="openTableScreen"
          />
          <PlayViewMenu v-model="view" :only="VIEW_ENTRIES" :labels="{ showZones: 'Room names' }" @reset-view="map?.resetView()" />
          <AppButton
            variant="live"
            size="sm"
            :icon="IconEncounter"
            label="Start a fight"
            :loading="starting"
            data-testid="explore-start-fight"
            @click="startFight"
          />
        </div>
      </header>
      <FightSetupDialog :encounter-id="setupFightId" discard-if-empty @close="setupFightId = null" />
    </template>

    <template #left>
      <ExplorePartyPanel
        :members="tokens"
        :selection="selection"
        :rooms="roomRows"
        @select-party="selectParty"
        @select-one="selectOne"
        @go="goTo"
      />
    </template>

    <template #map>
      <ExploreMap
        v-if="surface"
        ref="map"
        :surface="surface"
        :tokens="tokens"
        :rooms="roomLabels"
        :impassable="zoneGround.impassable"
        :fog-mask="fogMask"
        :fog-seen="sight"
        :door-states="doorStates"
        @door="onDoor"
        :entering-cells="enteringCells"
        :view="view"
        :selected-id="selectedId"
        :group-ids="groupIds"
        @move="onMove"
        @seat="seatAt"
        @frame="frame = $event"
        @select="onSelect"
        @update:group-ids="groupIds = $event"
      >
        <!-- Walking into a room moves the party there. A room with a fight set up in it offers to start it. -->
        <div
          v-if="offered && !setupFightId"
          data-slip
          data-testid="explore-encounter-slip"
          class="absolute left-1/2 top-3 flex -translate-x-1/2 flex-wrap items-center justify-center gap-3 rounded-md border border-border bg-popover px-4 py-2 shadow-lg"
        >
          <p class="text-body text-foreground">
            <strong>{{ offered.name }}</strong> is set here.<span v-if="morePrepared > 0" class="text-muted-foreground"> +{{ morePrepared }} more</span>
          </p>
          <!-- Keyed, so a sheet left open never starts the fight of the room walked into since. -->
          <StartFightButton :key="offered.id" :encounter-id="offered.id" :encounter-name="offered.name" size="sm" />
          <AppButton variant="ghost" size="sm" label="Not now" @click="notNow" />
        </div>
      </ExploreMap>

      <!-- No calibrated grid yet: the site plan, as the old runner drew it. Click a room to move the party. -->
      <div v-else-if="hasAnyMapLayer(site)" class="h-full overflow-y-auto p-4" data-testid="explore-plan">
        <LocationMap
          :stack="mapStack"
          :pins="site.map_pins"
          :children="pinnableChildren"
          :show-hidden-pins="true"
          show-regions
          :regions="regions"
          :spaces="siteSpaces"
          :party-room-id="currentRoomId"
          :reachable-room-ids="reachable"
          show-fog
          :fog-glimpsed="fogGlimpsed"
          @move-party="goTo"
        />
        <p class="mt-3 text-caption text-muted-foreground">
          This site's map has no grid yet, so the party moves room to room. Line the grid up in Edit map and they walk it square by square.
        </p>
      </div>
      <p v-else class="p-6 text-body text-muted-foreground">This site has no map yet. Move the party with the room list on the left.</p>
    </template>

    <template #right>
      <div v-if="triggerBeat && showTriggerPrompt" class="px-4 pt-4">
        <TriggerBeatPrompt :beat="{ title: triggerBeat.title }" @advance="advanceTriggerBeat" @dismiss="dismissTriggerPrompt" />
      </div>
      <ExploreRoomCard
        :site-id="site.id"
        :room="cardRoom"
        :entering="enteringRoom !== null"
        :regions="regions"
        :doors="doors"
        :door-state="doorStateOf"
        :loot="roomLoot"
        :campaign-id="campaign.activeCampaignId"
        :beat="currentBeat"
        @moved="usedDoorId = $event"
      />
    </template>
  </PlayShell>
</template>

<script setup lang="ts">
/**
 * Exploring a site (#1125 decision 9, canvas frame 09): the Play screen with the party walking the site's map. It
 * replaces the Atlas pane's Run layout. Where the party is as a ROOM is still `campaigns.current_location_id`
 * (moved with `useMoveParty`, whose arrival trigger records the room explored); where each character stands on the
 * grid is `campaigns.explore_party`, which a fight started here reads to seat everyone where they were.
 */
import ChatButton from "@/components/layout/ChatButton.vue";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { RouteLocationRaw } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import FightSetupDialog from "@/components/encounters/FightSetupDialog.vue";
import PlayShell from "@/components/encounters/play/PlayShell.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";
import PlayViewMenu from "@/components/encounters/play/PlayViewMenu.vue";
import { DEFAULT_PLAY_VIEW, type PlayViewState } from "@/components/encounters/play/playTypes";
import ExploreMap from "@/components/locations/explore/ExploreMap.vue";
import ExplorePartyPanel from "@/components/locations/explore/ExplorePartyPanel.vue";
import ExploreRoomCard from "@/components/locations/explore/ExploreRoomCard.vue";
import LocationMap from "@/components/locations/map/LocationMap.vue";
import TriggerBeatPrompt from "@/components/locations/run/TriggerBeatPrompt.vue";
import { useTableShows } from "@/composables/bookNook/useTableShows";
import { useLocationBattleSurface } from "@/composables/encounters/useEncounterRoom";
import { usePartySight } from "@/composables/encounters/usePartySight";
import { usePreparedEncounters } from "@/composables/encounters/usePreparedEncounters";
import { useStartFight } from "@/composables/encounters/useStartFight";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useHpMax } from "@/composables/party/useHpMax";
import { useExploreParty, usePartyTokenSizes } from "@/composables/locations/useExploreParty";
import { useHealPictureShape } from "@/composables/locations/useHealPictureShape";
import { useLocation, useLocations } from "@/composables/locations/useLocations";
import { useDoorStateForSite, useLocationStateForRooms } from "@/composables/locations/useLocationState";
import { useToast } from "@/composables/useToast";
import { useMapDoors } from "@/composables/locations/useMapDoors";
import { useMapMemory } from "@/composables/locations/useMapMemory";
import { useMoveParty } from "@/composables/locations/useMoveParty";
import { useRememberSight } from "@/composables/locations/useRememberSight";
import { shownCells } from "@/lib/battlemap/partySight";
import { useSiteDoors } from "@/composables/locations/useSiteDoors";
import { useBeatsStagedAt } from "@/composables/quests/useBeatsStagedAt";
import { useLootPlacements, useQuestBeat } from "@/composables/quests/useQuestFlow";
import { useHotkeys } from "@/composables/useHotkeys";
import { IconChevronLeft, IconEncounter, IconMonitor } from "@/lib/icons";
import { roomBeingEntered, roomCellIndex, type ExploreFrame, type RoomExploreState } from "@/lib/locations/explore";
import type { ExploreCell } from "@/rules/explore/explorePositions";
import { buildMapStack, hasAnyMapLayer } from "@/lib/locations/mapStack";
import { placeRoute } from "@/lib/locations/placeRoute";
import { buildDmFogPlan } from "@/lib/locations/siteFog";
import { entranceBattleCells, roomBattleCells, seatPartyOutside, seedPartyPositions, standableCells } from "@/lib/locations/exploreSeating";
import { doorSegment } from "@/lib/locations/doors";
import { partyRoomInSite, siteReachability } from "@/lib/locations/siteRun";
import { bindableSpaces, isInteriorType, isSiteType } from "@/lib/locations/tiers";
import { compareSiblings } from "@/lib/locations/tree";
import { questLink } from "@/lib/quests/navigation";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import type { TableShows } from "@/types/bookNook.types";
import type { Location } from "@/types/location.types";

const route = useRoute();
const router = useRouter();
const campaign = useCampaignStore();
const auth = useAuthStore();

const siteId = computed(() => route.params.id as string);
const { data: site } = useLocation(siteId);

// Only a site has a floor plan to walk; anything else is the Atlas's to show.
watch(
  site,
  (loaded) => {
    if (loaded && !isSiteType(loaded.location_type)) void router.replace(placeRoute(loaded.id));
  },
  { immediate: true },
);

// ── The site: its rooms in the DM's order, doors, regions ───────────────────
const { data: children } = useLocations(siteId);
const rooms = computed<Location[]>(() =>
  (children.value ?? []).filter((l) => isInteriorType(l.location_type)).sort(compareSiblings),
);
const roomIds = computed(() => rooms.value.map((r) => r.id));
const siteSpaces = computed(() => bindableSpaces(children.value ?? []));
const pinnableChildren = computed<Location[]>(() => (children.value ?? []).filter((l) => !isInteriorType(l.location_type)));
const { stateOf } = useLocationStateForRooms(roomIds);
const isExplored = (roomId: string) => stateOf(roomId, "explored")?.value === true;

const { surface, zoneGround, regions: regionRows } = useLocationBattleSurface(siteId);
// The picture's shape is how the fight server knows where the map ends (#1202); the DM opening the map records it.
useHealPictureShape({ place: () => surface.value?.mapLocation, enabled: () => auth.isDM });
const regions = computed(() => regionRows.value ?? []);
const doorsQuery = useSiteDoors(roomIds);
const doors = computed(() => doorsQuery.data.value ?? []);
const { stateOf: doorStateOf } = useDoorStateForSite(siteId);

// ── Where the party is as a room, and what it can reach ─────────────────────
const currentRoomId = computed(() => partyRoomInSite(campaign.activeCampaign?.current_location_id ?? null, roomIds.value));
const currentRoom = computed(() => rooms.value.find((r) => r.id === currentRoomId.value) ?? null);
const reachable = computed(() => {
  const unlocked = new Set(doors.value.filter((d) => doorStateOf(d.id, "unlocked")?.value === true).map((d) => d.id));
  return siteReachability(currentRoomId.value, doors.value, unlocked);
});
const { moveParty } = useMoveParty();

// ── Where each character stands on the grid ─────────────────────────────────
const { data: party } = useActiveParty();
const roomCells = computed(() => (surface.value ? roomBattleCells(regions.value, surface.value.calibration) : null));
/** Where in each room somebody can be stood. */
const seatCells = computed(() => (roomCells.value ? standableCells(roomCells.value, zoneGround.value.impassable) : null));
const roomIndex = computed(() => (surface.value ? roomCellIndex(regions.value, surface.value.calibration) : new Map()));
const sizeOf = usePartyTokenSizes(party);
const frame = ref<ExploreFrame | null>(null);
// The party column reads each token's hit points: the maximum is what the rules make of the stored number, never the stored number.
const { hpFor } = useHpMax();
const partyWithHp = computed(() => party.value?.map((m) => ({ ...m, current_hp: hpFor(m).current, max_hp: hpFor(m).max })));
const { tokens, place, seatAt } = useExploreParty({
  siteId,
  members: () => (surface.value ? partyWithHp.value : undefined),
  roomCells: seatCells,
  roomOrder: roomIds,
  partyRoomId: currentRoomId,
  // An Entrance zone is where the party walks in (#1125): an unplaced party is seated there first.
  entranceCells: computed(() => (surface.value ? entranceBattleCells(regions.value, surface.value.calibration) : [])),
  frame,
  sizeOf,
});

// ── Who moves: everyone, until the DM picks one token ───────────────────────
const selectedId = ref<string | null>(null);
const groupIds = ref<string[]>([]);
const tokenIds = computed(() => tokens.value.map((t) => t.instance_id));
const selection = computed<ReadonlySet<string>>(() => new Set(groupIds.value.length > 1 ? groupIds.value : selectedId.value ? [selectedId.value] : []));

function selectParty() {
  groupIds.value = tokenIds.value.length > 1 ? tokenIds.value : [];
  selectedId.value = tokenIds.value[0] ?? null;
}
function selectOne(instanceId: string) {
  groupIds.value = [];
  selectedId.value = instanceId;
}
// Nothing picked (or the party changed under the pick) means everyone.
watch(
  tokenIds,
  (ids) => {
    if (selectedId.value === null || !ids.includes(selectedId.value)) selectParty();
  },
  { immediate: true },
);
function onSelect(id: string | null) {
  if (id === null) selectParty();
  else selectedId.value = id;
}
// Escape goes back to the whole party, and is bound only while one of several is picked: bound always, it took every
// press on this screen and the scratchpad's Escape was never reached (#1208).
const onePicked = computed(() => tokenIds.value.length > 1 && groupIds.value.length !== tokenIds.value.length);
useHotkeys(() =>
  onePicked.value
    ? [{ combo: "escape", description: "Move the whole party again", hidden: true, dismiss: true, handler: selectParty }]
    : [],
);

function onMove(positions: Record<string, ExploreCell>) {
  place(positions);
}

// ── Stepping into a room ────────────────────────────────────────────────────
const lead = computed(() => {
  const picked = tokens.value.find((t) => t.instance_id === selectedId.value && t.position);
  const token = picked ?? tokens.value.find((t) => t.position);
  return token?.position ? { position: token.position, footprint: token.footprint ?? 1 } : null;
});
const enteringRoomId = computed(() => roomBeingEntered(lead.value, roomIndex.value, currentRoomId.value));
const enteringRoom = computed(() => rooms.value.find((r) => r.id === enteringRoomId.value) ?? null);

async function goTo(roomId: string, walked = false): Promise<boolean> {
  const room = rooms.value.find((r) => r.id === roomId);
  if (!room) return false;
  // A room the token physically walked into is where the party is: the door graph has no say, so nothing is asked.
  return moveParty({ roomId, roomName: room.name, currentRoomId: currentRoomId.value, reachable: walked ? null : reachable.value });
}
// ── The tokens and the party's place agree ──────────────────────────────────
// Walking is the DM moving tokens; the party's place is the campaign's. So a move made off the map (a way out on the
// room card, the list, the story, another screen) takes the tokens with it, and is never read as walking back.
const roomUnderLead = computed(() => roomBeingEntered(lead.value, roomIndex.value, null));

/** The way the party last left by from the room card; other moves name none. */
const usedDoorId = ref<string | null>(null);

function followParty(at: string, leftRoomId: string | null) {
  const cells = roomCells.value;
  if (!cells || !seatCells.value || !party.value) return;
  if (cells.has(at)) {
    place(seedPartyPositions(party.value, seatCells.value, roomIds.value, at));
    return;
  }
  if (at !== siteId.value || !leftRoomId || !frame.value || !surface.value || !lead.value) return;
  // Just outside the door they left by; a move that named none takes the room's first way out, else where they stood.
  const out = doors.value.filter((d) => d.from_location_id === leftRoomId && d.leads_out);
  const door = out.find((d) => d.id === usedDoorId.value) ?? out[0];
  usedDoorId.value = null;
  const line = door ? doorSegment(door) : null;
  const { origin_cell_x, origin_cell_y } = surface.value.calibration;
  const near = line
    ? { x: (line[0][0] + line[1][0]) / 2 - (origin_cell_x ?? 0), y: (line[0][1] + line[1][1]) / 2 - (origin_cell_y ?? 0) }
    : lead.value.position;
  place(seatPartyOutside({ members: party.value, roomCells: cells, near, frame: frame.value, sizeOf, impassable: zoneGround.value.impassable }));
}

watch(
  () => {
    const at = campaign.activeCampaign?.current_location_id ?? null;
    // Outside seating needs the picture's size, which the map reports once it has drawn.
    const ready = lead.value !== null && roomCells.value !== null && (at !== siteId.value || frame.value !== null);
    return [at, roomUnderLead.value, ready] as const;
  },
  ([at, under, ready], previous) => {
    if (!ready) return;
    const seenBefore = previous?.[2] === true;
    const inThisSite = at !== null && (at === siteId.value || roomIds.value.includes(at));
    if (inThisSite && (!seenBefore || at !== previous?.[0])) {
      // On first sight, tokens standing in the open are where the DM left them.
      if (under !== at && (seenBefore || under !== null)) followParty(at, under);
      return;
    }
    // A room the lead walked into is where the party is, explored or not; the arrival trigger marks it explored.
    if (under !== null && under !== currentRoomId.value) void goTo(under, true);
  },
  { immediate: true },
);

// ── What the party sees, and what the map remembers of it (epic #1133) ───────
// Exploring is the DM's controlling window, so it is the one that writes the memory and the doors. A door opened here
// is the map's, so it stays open into a fight and after it (#1134). No darkness is played here.
const grid = computed(() => (frame.value ? { cols: Math.ceil(frame.value.across), rows: Math.ceil(frame.value.down) } : null));
const toast = useToast();
const { doorStates, setDoor } = useMapDoors(() => campaign.activeCampaignId, siteId);
const { sight } = usePartySight({ live: () => surface.value?.live ?? null, doorStates, zones: [], tokens, grid });
function onDoor(id: string, open: boolean) {
  setDoor(id, open).catch((error: unknown) => toast.error(toast.fromError(error, "Couldn't save the door.")));
}
const mapMemory = useMapMemory(() => campaign.activeCampaignId, siteId);
// Written only once there is a campaign: with none the memory cannot be read, and a write would fail loudly.
useRememberSight({ memory: mapMemory, sight, enabled: () => !!campaign.activeCampaignId });
const fogMask = computed(() => shownCells(mapMemory.memory.value, sight.value));

// ── A fight set up in the room the party stands in ──────────────────────────
const { prepared } = usePreparedEncounters(() => campaign.activeCampaignId, currentRoomId);
// "Not now" holds for as long as the party stays in that room.
const notNowRoomId = ref<string | null>(null);
watch(currentRoomId, () => {
  notNowRoomId.value = null;
});
const offered = computed(() => (prepared.value.length > 0 && notNowRoomId.value !== currentRoomId.value ? prepared.value[0] : null));
const morePrepared = computed(() => Math.max(prepared.value.length - 1, 0));
function notNow() {
  notNowRoomId.value = currentRoomId.value;
}

// ── What the map paints ─────────────────────────────────────────────────────
const roomLabels = computed(() =>
  rooms.value.flatMap((r) => {
    const cells = roomCells.value?.get(r.id);
    return cells ? [{ id: r.id, name: r.name, cells }] : [];
  }),
);
const enteringCells = computed(() => (enteringRoomId.value ? (roomCells.value?.get(enteringRoomId.value) ?? []) : []));

const roomRows = computed(() =>
  rooms.value.map((r): { id: string; name: string; state: RoomExploreState } => ({
    id: r.id,
    name: r.name,
    state: r.id === enteringRoomId.value ? "entering" : isExplored(r.id) ? "explored" : "hidden",
  })),
);

const view = ref<PlayViewState>({ ...DEFAULT_PLAY_VIEW, showFog: false });
const VIEW_ENTRIES = ["showGrid", "showZones", "showTokens"] as const;
const map = ref<InstanceType<typeof ExploreMap> | null>(null);

// ── The plan, for a site whose grid is not lined up yet ─────────────────────
const mapStack = computed(() => buildMapStack(site.value));
// The grid is not lined up yet on a site that falls back to the plan, so only the plan keeps the room-level hint.
const dmFogPlan = computed(() =>
  buildDmFogPlan(
    regions.value,
    rooms.value,
    isExplored,
    (id) => stateOf(id, "cleared")?.value === true,
    (id) => stateOf(id, "looted")?.value === true,
  ),
);
const fogGlimpsed = computed(() => dmFogPlan.value.glimpsed);

// ── The room card ───────────────────────────────────────────────────────────
const cardRoom = computed(() => enteringRoom.value ?? currentRoom.value);
const cardRoomId = computed(() => cardRoom.value?.id ?? "");
const { data: cardLoot } = useLootPlacements({ locationId: cardRoomId });
const roomLoot = computed(() => cardLoot.value ?? []);

const beatSpaceIds = computed(() => [siteId.value, ...(cardRoom.value ? [cardRoom.value.id] : [])]);
const { data: stagedBeats } = useBeatsStagedAt(beatSpaceIds);
const currentBeat = computed(() => {
  const beats = stagedBeats.value ?? [];
  if (!beats.length) return null;
  // A beat staged in the room is more relevant than one at the site; the latest touch wins a tie.
  const atRoom = cardRoom.value ? beats.filter((b) => b.staged_at_location_id === cardRoom.value?.id) : [];
  const candidates = atRoom.length ? atRoom : beats.filter((b) => b.staged_at_location_id === siteId.value);
  return [...candidates].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;
});

// A trigger zone over the room the party is in can name a beat from anywhere in the quest graph (#868 S12/S13).
const dismissedTriggerRoomId = ref<string | null>(null);
watch(currentRoomId, () => {
  dismissedTriggerRoomId.value = null;
});
const triggerBeatId = computed(() => {
  const roomId = currentRoomId.value;
  const roomRegion = roomId ? regions.value.find((r) => r.region_role === "space" && r.space_location_id === roomId) : undefined;
  if (!roomRegion) return null;
  const roomCellSet = new Set(roomRegion.cells);
  const zone = regions.value.find(
    (r) => r.region_role === "zone" && r.zone_kind === "trigger" && !!r.zone_payload.beat_id && r.cells.some((c) => roomCellSet.has(c)),
  );
  return zone?.zone_payload.beat_id ?? null;
});
const { data: triggerBeat } = useQuestBeat(computed(() => triggerBeatId.value ?? ""));
const showTriggerPrompt = computed(() => !!triggerBeat.value && dismissedTriggerRoomId.value !== currentRoomId.value);
function advanceTriggerBeat() {
  const target = triggerBeat.value;
  if (!target) return;
  const to: RouteLocationRaw = questLink(target.quest_id, { beat: target.id, open: true });
  void router.push(to);
}
function dismissTriggerPrompt() {
  dismissedTriggerRoomId.value = currentRoomId.value;
}

const TABLE_SHOWS_OPTIONS = [
  { value: "picture", label: "Picture" },
  { value: "map", label: "Map" },
] as const;
// Kept with the party's position (`campaigns.table_shows`), not sent as a moment: a TV that joins late reads it.
const { tableShows, setTableShows, isSaving: savingTableShows } = useTableShows();
function onTableShows(value: TableShows) {
  setTableShows(value).catch((error: unknown) => toast.error(toast.fromError(error, "Couldn't change what is on the table.")));
}

/** The table screen is a second window, for a screen the table looks at; it follows the party from there. */
function openTableScreen() {
  window.open(`/locations/${siteId.value}/table`, "_blank", "noopener,noreferrer");
}

// A fight starts where the party stands: in their room when they are in one, else at the site.
const { startFightAt, starting } = useStartFight();
const setupFightId = ref<string | null>(null);
async function startFight() {
  const where = currentRoom.value ?? site.value;
  if (where) setupFightId.value = await startFightAt(where.id, `${where.name} fight`);
}

/** Back to the site in the Atlas, where the way into exploring started. */
function backToAtlas() {
  void router.push(placeRoute(siteId.value));
}
</script>
