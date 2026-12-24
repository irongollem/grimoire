<template>
  <section class="flex flex-col gap-3" :aria-label="verticalOnly ? 'Vertical ways out' : 'Ways out'">
    <!-- `hideHeader` for a caller that already renders its own section
         heading (the Travel tab's "Ways out") — a second
         "Ways out" title right beneath the first read as a mistake, not
         emphasis. -->
    <header v-if="!hideHeader" class="flex items-center gap-2">
      <IconDoor class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <h3 class="text-heading-sm font-bold text-foreground">{{ verticalOnly ? "Vertical ways out" : "Ways out" }}</h3>
      <TagChip
        v-if="rows.length"
        class="ml-auto uppercase"
      >{{ rows.length }}</TagChip>
    </header>

    <div v-if="rows.length" class="flex flex-col gap-1.5">
      <div v-for="row in rows" :key="row.door.id" class="flex flex-col gap-1.5 rounded-md border border-border bg-card px-3 py-2">
        <div class="flex min-w-0 items-center gap-2">
          <component :is="DOOR_KIND_ICONS[row.door.door_kind]" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span data-testid="way-title" class="min-w-0 flex-1 wrap-break-word text-caption font-semibold text-foreground">
            <!-- A room's view links the room on the other side. -->
            <template v-if="row.otherId">
              {{ row.lead }}
              <RouterLink :to="placeRoute(row.otherId)" class="transition-colors hover:text-primary">{{ row.otherName }}</RouterLink>
            </template>
            <template v-else>{{ row.title }}</template>
          </span>

          <span v-if="row.door.is_secret" class="shrink-0 rounded bg-tone-arcane/15 px-1.5 py-0.5 text-label uppercase text-ink-arcane">secret</span>
          <span v-if="row.door.starts_locked" class="shrink-0 rounded bg-tone-caution/15 px-1.5 py-0.5 text-label uppercase text-ink-caution">locked</span>
          <span v-if="row.isVertical" class="shrink-0 rounded bg-tone-info/15 px-1.5 py-0.5 text-label uppercase text-ink-info">{{ DOOR_KIND_LABELS[row.door.door_kind] }}</span>
          <TagChip v-if="row.isOneSided" class="shrink-0 uppercase">{{ ONE_SIDED_DOOR_LABEL }}</TagChip>
          <DoorLightButton :door-id="row.door.id" :placed="row.door.edge_key !== null" />

          <template v-if="!verticalOnly && editable">
            <AppButton
              variant="ghost"
              size="icon-xs"
              :icon="expandedIds.has(row.door.id) ? IconChevronUp : IconChevronDown"
              tooltip="Edit this way out"
              class="shrink-0"
              @click="toggleExpanded(row.door.id)"
            />
            <AppButton
              variant="ghost"
              tone="danger"
              size="icon-xs"
              :icon="IconClose"
              tooltip="Remove this way out"
              class="shrink-0"
              @click="removeDoor(row.door.id)"
            />
          </template>
        </div>
        <p class="pl-6 text-caption text-muted-foreground">
          <template v-if="row.isUnplaced && editable">Not placed on the plan yet: {{ row.subtitle.toLowerCase() }}</template>
          <template v-else>{{ row.subtitle }}</template>
          <!-- Read-only, an unplaced way out says so and points at the one
               place it can be fixed: the editor's Plan (#1125, frame 02). -->
          <template v-if="row.isUnplaced && !editable">
            <TagChip class="ml-1.5">not on the map</TagChip>
            <RouterLink
              :to="mapEditorRoute(siteId, 'zoning')"
              class="ml-1.5 text-caption font-semibold text-primary hover:underline"
            >Place it</RouterLink>
          </template>
        </p>

        <Transition v-if="!verticalOnly && editable" v-bind="drawerTransition()">
          <div v-if="expandedIds.has(row.door.id)" class="flex flex-col gap-2 border-t border-border pt-2">
            <div class="flex flex-wrap items-center gap-4">
              <AppButton
                variant="ghost"
                size="xs"
                :active="row.door.is_one_way"
                tooltip="Passable only from this side"
                @click="toggleFlag(row.door, 'is_one_way')"
              >One-way</AppButton>
              <AppButton
                variant="ghost"
                size="icon-xs"
                :icon="IconLock"
                :active="row.door.starts_locked"
                :tooltip="row.door.lock_note ? `Starts locked: ${row.door.lock_note}` : 'Starts locked'"
                @click="toggleFlag(row.door, 'starts_locked')"
              />
              <AppButton
                variant="ghost"
                size="icon-xs"
                :icon="IconHide"
                :active="row.door.is_secret"
                tooltip="Secret: hidden until the party finds it"
                @click="toggleFlag(row.door, 'is_secret')"
              />
              <!-- A way with no far end is either not traced yet or goes out into the place (#1468). -->
              <AppButton
                v-if="row.door.to_location_id === null"
                variant="ghost"
                size="xs"
                :active="row.door.leads_out"
                :tooltip="`Leads ${outsideLabel(siteName)}`"
                @click="toggleFlag(row.door, 'leads_out')"
              >Leads outside</AppButton>
              <AppSelect
                :model-value="row.door.door_kind"
                size="xs"
                aria-label="Way-out kind"
                @update:model-value="(kind) => commit(row.door, { door_kind: kind as DoorKind })"
              >
                <option v-for="kind in DOOR_KINDS" :key="kind" :value="kind">{{ DOOR_KIND_LABELS[kind] }}</option>
              </AppSelect>
            </div>

            <PlacementNoteInput
              v-if="row.door.starts_locked"
              :model-value="row.door.lock_note"
              placeholder="What opens it, e.g. the brass key"
              @commit="(value) => onLockNoteCommit(row.door, value)"
            />
            <PlacementNoteInput
              :model-value="row.door.label"
              placeholder="Label, e.g. iron grille"
              @commit="(value) => onLabelCommit(row.door, value)"
            />

            <DoorFeatureCard
              v-if="featureRefOf(row.door) && !changingFeatureIds.has(row.door.id)"
              :feature-id="featureRefOf(row.door)!"
            >
              <template #actions>
                <AppButton label="Change feature" size="xs" variant="subtle" @click="startChangingFeature(row.door.id)" />
              </template>
            </DoorFeatureCard>
            <div v-else class="flex flex-col gap-1.5">
              <EntityCombobox
                :model-value="featureRefOf(row.door) ?? ''"
                :options="featureOptions"
                placeholder="Governed by a feature…"
                @update:model-value="(featureId) => onFeatureSelect(row.door, featureId)"
              />
              <AppButton
                v-if="!showAllFeatures && otherFeatures.length"
                variant="link"
                size="inline-xs"
                label="Show all features"
                class="self-start"
                @click="showAllFeatures = true"
              />
            </div>
          </div>
        </Transition>
      </div>
    </div>
    <p v-else class="text-caption italic text-muted-foreground">
      {{ verticalOnly ? "No ways up or down yet." : editable ? "No ways out yet." : "No ways out yet. Draw them in the map editor." }}
    </p>

    <!-- Inline add (frame 27): folded behind "+ Add a way". From a room, From is that room and is not asked. -->
    <AppButton
      v-if="!verticalOnly && editable && !formOpen"
      variant="outline"
      size="sm"
      class="self-start"
      :icon="IconAdd"
      label="Add a way"
      @click="formOpen = true"
    />
    <div v-if="!verticalOnly && editable && formOpen" class="flex flex-col gap-2 rounded-md border border-dashed border-border bg-muted/40 px-3 py-2">
      <div :class="roomId ? undefined : 'grid grid-cols-2 gap-2'">
        <EntityCombobox v-if="!roomId" v-model="newFromId" :options="spaces" placeholder="From…" />
        <EntityCombobox v-model="newToId" :options="toOptions" placeholder="To…" />
      </div>
      <AppSelect v-model="newKind" size="xs" aria-label="Way-out kind">
        <option v-for="kind in DOOR_KINDS" :key="kind" :value="kind">{{ DOOR_KIND_LABELS[kind] }}</option>
      </AppSelect>
      <AppInput
        v-model="newLabel"
        type="text"
        tone="bare"
        size="xs"
        placeholder="Label, e.g. iron grille"
        class="px-0 text-caption"
      />
      <div class="flex flex-wrap items-center gap-4">
        <AppCheckbox v-model="newIsOneWay" label="One-way" size="sm" />
        <AppCheckbox v-model="newStartsLocked" label="Starts locked" size="sm" />
        <AppCheckbox v-model="newIsSecret" label="Secret" size="sm" />
      </div>
      <AppInput
        v-if="newStartsLocked"
        v-model="newLockNote"
        type="text"
        size="xs"
        placeholder="What opens it: the brass key, DC 15 thieves' tools…"
      />
      <AppButton
        variant="ghost"
        size="inline-xs"
        label="Add"
        class="self-start"
        :disabled="!fromId || !newToId || fromId === newToId || isCreating"
        @click="addDoor"
      />
    </div>
    <p v-if="!verticalOnly && editable" class="text-caption text-muted-foreground">
      Kind, one way, locked with a key note, secret, label and remove open on a row.
    </p>
  </section>
</template>

<script setup lang="ts">
/**
 * "Ways out", lifted to the site (#868, epic #780, frames 03/06/11).
 * A site-tier place has as many as eight of them, and no one-room panel
 * ever showed the graph as a whole. This panel reads `useSiteDoors` directly —
 * every door whose origin is one of the site's own bindable spaces (#868
 * widened the endpoint guard from "two rooms" to "two bindable spaces sharing
 * a parent"), so unlike the room-level composable this never needs
 * `doorsFromRoomPerspective`'s incoming-door merge: a door between two
 * children of this site always has its `from` side among `spaces` already.
 *
 * `verticalOnly` renders the frame-06 variant — title, filtered rows, no add
 * form — for a levels rail (S6) to mount without also offering to author a
 * new door from that context.
 *
 * With `roomId` the same panel is one room's list, so a
 * room and its site never drift apart: one graph, one interaction model, whether you
 * read it from a room or from the site. The three authored flags are live toggles. Editing `door_kind` after creation is likewise
 * allowed — `LocationDoorUpdate` always has — because only the *endpoints* are
 * a delete-and-recreate; everything else, including which feature governs a
 * door, is prep that gets revised.
 */
import TagChip from "@/components/common/TagChip.vue";
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import DoorLightButton from "@/components/locations/place/DoorLightButton.vue";
import PlacementNoteInput from "@/components/locations/place/PlacementNoteInput.vue";
import DoorFeatureCard from "@/components/locations/place/DoorFeatureCard.vue";
import { drawerTransition } from "@/lib/motion";
import { mapEditorRoute, placeRoute } from "@/lib/locations/placeRoute";
import { IconChevronDown, IconChevronUp, IconClose, IconDoor, IconHide, IconLock, IconAdd } from "@/lib/icons";
import { useToast } from "@/composables/useToast";
import { useDungeonFeatureIndex } from "@/composables/dungeon-features/useDungeonFeatures";
import { featureRefColumns, featureRefOf } from "@/lib/dungeon-features/library";
import { useSiteDoors } from "@/composables/locations/useSiteDoors";
import type { SiteDoorWithSpaces } from "@/composables/locations/useSiteDoors";
import {
  useCreateLocationDoor,
  useUpdateLocationDoor,
  useDeleteLocationDoor,
} from "@/composables/locations/useLocationDoors";
import {
  DOOR_KIND_ICONS,
  ONE_SIDED_DOOR_LABEL,
  OUTSIDE_WAY,
  doorSubtitle,
  doorTitle,
  doorsOfSpace,
  farEndColumns,
  outsideLabel,
  verticalWays,
} from "@/lib/locations/doors";
import { DOOR_KINDS, DOOR_KIND_LABELS, VERTICAL_DOOR_KINDS } from "@/types/locationDoor.types";
import type { DoorKind, LocationDoorInsert, LocationDoorUpdate } from "@/types/locationDoor.types";
import type { DungeonFeatureType } from "@/types/dungeonFeature.types";
import type { LocationType } from "@/types/location.types";

export interface WaysOutSpace {
  id: string;
  name: string;
  location_type: LocationType;
}

// Doors are scoped by `spaces`, exhaustive for the site; `siteId` only builds
// the "Place it" link into this site's editor.
const { siteId, siteName, spaces, roomId, verticalOnly = false, hideHeader = false, editable = false } = defineProps<{
  siteId: string;
  /** The place's name, for the add form's "outside, into …" (a listed way carries its own). */
  siteName?: string;
  spaces: WaysOutSpace[];
  /** One room's view (#1460, frame 27): only the ways touching this room, each titled from it whichever end
   *  it is stored at, and the add form's From is this room. `spaces` is then the room and its siblings. */
  roomId?: string;
  /** Renders the frame-06 "Vertical ways out" variant: filtered, read-only,
   *  no add form — for a levels rail to mount. */
  verticalOnly?: boolean;
  /** Suppresses the icon+title+count header — for a caller (the Travel tab)
   *  that already renders its own "Ways out" section heading above this. */
  hideHeader?: boolean;
  /** Which surface this is mounted on (#1125), not a mode: the Travel tab and the editor's Plan
   *  drawer pass true and get the add form, expand-to-edit and remove; the
   *  levels rail reads the same list without them. The row's
   *  own badges (secret/locked/kind) read as facts on both. */
  editable?: boolean;
}>();

const toast = useToast();

// ── Doors ───────────────────────────────────────────────────────────────────────
const spaceIds = computed(() => spaces.map((s) => s.id));
const doorsQuery = useSiteDoors(spaceIds);
const doors = computed(() => doorsQuery.data.value ?? []);
const names = computed(() => new Map(spaces.map((s) => [s.id, s.name])));

const filteredDoors = computed(() => (verticalOnly ? verticalWays(doors.value) : doors.value));

interface WaysOutRow {
  door: SiteDoorWithSpaces;
  title: string;
  subtitle: string;
  isVertical: boolean;
  /** Never placed on the plan — no `edge_key` — a hand-made row from before
   *  #884, or one added from this panel's own form since. "Place it" arms
   *  the door tool for exactly this door (#884, Build step 6). */
  isUnplaced: boolean;
  /** Placed, but the edge it sits on has a region on only one side (#884) —
   *  a way out to untraced space, not an error. Resolves itself once the far
   *  side is traced; nothing to do here but say so. */
  isOneSided: boolean;
  /** Room view: "Region 2 →" and the room on the other end, which links. Null in the site view. */
  lead: string;
  otherId: string | null;
  otherName: string;
}

// A room reads only its own ways, merged from either storage direction; a one-way way INTO it is not one of its
// ways out, same rule the room list always had (`doorsOfSpace`).
const roomViews = computed(() => (roomId ? doorsOfSpace(filteredDoors.value, roomId) : null));
const sourceDoors = computed(() => roomViews.value?.map((v) => v.door) ?? filteredDoors.value);
const otherEnd = (door: SiteDoorWithSpaces) => roomViews.value?.find((v) => v.door.id === door.id);

function roomTitle(door: SiteDoorWithSpaces, other: string): { lead: string; title: string } {
  const arrow = VERTICAL_DOOR_KINDS.has(door.door_kind) ? "↓" : "→";
  const lead = `${names.value.get(roomId ?? "") ?? "???"} ${arrow}`;
  return { lead, title: `${lead} ${other}` };
}

const rows = computed<WaysOutRow[]>(() =>
  [...sourceDoors.value]
    .map((door) => {
      const end = otherEnd(door);
      const named = end ? roomTitle(door, end.otherRoomName) : null;
      return {
      door,
      // `doorTitle` itself reads `ONE_SIDED_DOOR_LABEL` for a null
      // `to_location_id` (#884) — see that function's own docstring; a way out (#1468) names the place.
      title: named?.title ?? doorTitle(door, names.value),
      lead: named?.lead ?? "",
      otherId: end?.otherRoomId ?? null,
      otherName: end?.otherRoomName ?? "",
      subtitle: doorSubtitle(door),
      isVertical: VERTICAL_DOOR_KINDS.has(door.door_kind),
      isUnplaced: door.edge_key === null,
      isOneSided: door.edge_key !== null && door.to_location_id === null && !door.leads_out,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title)),
);

// ── Expand / collapse ────────────────────────────────────────────────────────────
const expandedIds = ref(new Set<string>());
function toggleExpanded(doorId: string) {
  const next = new Set(expandedIds.value);
  if (next.has(doorId)) next.delete(doorId);
  else next.add(doorId);
  expandedIds.value = next;
}

// ── Editing an existing door: authored prep, revised freely ─────────────────────
const { mutate: updateDoor } = useUpdateLocationDoor();

function commit(door: SiteDoorWithSpaces, update: LocationDoorUpdate) {
  updateDoor({ id: door.id, update }, { onError: (e) => toast.error(toast.fromError(e)) });
}

function toggleFlag(door: SiteDoorWithSpaces, flag: "is_one_way" | "starts_locked" | "is_secret" | "leads_out") {
  commit(door, { [flag]: !door[flag] });
}

function onLabelCommit(door: SiteDoorWithSpaces, value: string) {
  const next = value.trim();
  if (next !== door.label) commit(door, { label: next });
}

function onLockNoteCommit(door: SiteDoorWithSpaces, value: string) {
  const next = value.trim();
  const current = door.lock_note ?? "";
  if (next !== current) commit(door, { lock_note: next === "" ? null : next });
}

// ── Governing feature (frame 11) ─────────────────────────────────────────────────
const CONNECTION_FEATURE_TYPES: ReadonlySet<DungeonFeatureType> = new Set([
  "Secret Door",
  "Hidden Passage",
  "Moving Wall",
  "Door",
  "Lock",
]);
const showAllFeatures = ref(false);
const changingFeatureIds = ref(new Set<string>());
function startChangingFeature(doorId: string) {
  changingFeatureIds.value = new Set([...changingFeatureIds.value, doorId]);
}

// Only the editable edit drawer offers features to pick from.
// The index offers Grimoire's library features beside the DM's own; the same
// Secret Door / Hidden Passage / Moving Wall / Door / Lock filter applies to both.
const { data: allFeatures } = useDungeonFeatureIndex(() => ({ enabled: editable }));
const connectionFeatures = computed(() =>
  (allFeatures.value ?? []).filter((f) => CONNECTION_FEATURE_TYPES.has(f.feature_type)),
);
const otherFeatures = computed(() =>
  (allFeatures.value ?? []).filter((f) => !CONNECTION_FEATURE_TYPES.has(f.feature_type)),
);
const featureOptions = computed(() =>
  showAllFeatures.value ? [...connectionFeatures.value, ...otherFeatures.value] : connectionFeatures.value,
);

function onFeatureSelect(door: SiteDoorWithSpaces, featureId: string) {
  commit(door, featureRefColumns(featureId || null));
  if (changingFeatureIds.value.has(door.id)) {
    const next = new Set(changingFeatureIds.value);
    next.delete(door.id);
    changingFeatureIds.value = next;
  }
}

// ── Remove ────────────────────────────────────────────────────────────────────────
const { mutate: deleteDoor } = useDeleteLocationDoor();
function removeDoor(id: string) {
  deleteDoor(id, { onError: (e) => toast.error(toast.fromError(e)) });
}

// ── Inline add ────────────────────────────────────────────────────────────────────
const newFromId = ref("");
const newToId = ref("");
const newKind = ref<DoorKind>("door");
const newLabel = ref("");
const newIsOneWay = ref(false);
const newStartsLocked = ref(false);
const newIsSecret = ref(false);
const newLockNote = ref("");

// A door cannot join a space to itself — excluded from the "to" picker rather
// than merely validated on submit, so the DM never selects the invalid pair.
const fromId = computed(() => roomId ?? newFromId.value);
const toOptions = computed(() => [
  { id: OUTSIDE_WAY, name: outsideLabel(siteName) },
  ...spaces.filter((s) => s.id !== fromId.value),
]);
const formOpen = ref(false);

const { mutate: createDoor, isPending: isCreating } = useCreateLocationDoor();

function buildInsert(): LocationDoorInsert {
  return {
    from_location_id: fromId.value,
    ...farEndColumns(newToId.value),
    label: newLabel.value.trim(),
    is_one_way: newIsOneWay.value,
    starts_locked: newStartsLocked.value,
    lock_note: newStartsLocked.value ? newLockNote.value.trim() || null : null,
    is_secret: newIsSecret.value,
    door_kind: newKind.value,
  };
}

function addDoor() {
  if (!fromId.value || !newToId.value || fromId.value === newToId.value) return;
  createDoor(buildInsert(), {
    onSuccess: () => {
      newFromId.value = "";
      newToId.value = "";
      formOpen.value = false;
      newKind.value = "door";
      newLabel.value = "";
      newIsOneWay.value = false;
      newStartsLocked.value = false;
      newIsSecret.value = false;
      newLockNote.value = "";
    },
    onError: (e) => toast.error(toast.fromError(e)),
  });
}
</script>
