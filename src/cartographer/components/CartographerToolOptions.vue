<template>
  <CartographerOptionsSlip
    :title="title"
    :caption="caption"
    :tools="familyTools"
    :active-tool="activeTool"
    hints
    @update:active-tool="emit('update:activeTool', $event as Tool)"
  >
    <!-- Select: what it picked shows that thing's own controls (the Light and Place branches below); a cell, a
         read-only summary, compact until opened. -->
    <template v-if="activeTool === 'select' && !selectedPicked">
      <template v-if="selectedCell">
        <span class="text-caption text-muted-foreground">
          Cell {{ selectedCell[0] }}, {{ selectedCell[1] }}: {{ cellSummary }}
        </span>
        <AppButton
          variant="ghost"
          fill="muted"
          size="xs"
          :label="detailsOpen ? 'Less' : 'Details'"
          :aria-expanded="detailsOpen"
          @click="detailsOpen = !detailsOpen"
        />
        <dl v-if="detailsOpen" class="basis-full space-y-1 text-caption">
          <div class="flex items-center justify-between gap-4">
            <dt class="text-muted-foreground">Floor</dt>
            <dd class="text-foreground">{{ selectedCellFloor ? "Yes" : "No" }}</dd>
          </div>
          <div class="flex items-center justify-between gap-4">
            <dt class="text-muted-foreground">Rock</dt>
            <dd class="text-foreground">{{ selectedCellSolid ? "Yes" : "No" }}</dd>
          </div>
          <div v-if="selectedCellEdges.length">
            <dt class="text-muted-foreground mb-0.5">Edges</dt>
            <dd v-for="e in selectedCellEdges" :key="e.side" class="flex items-center justify-between gap-4">
              <span>{{ e.side }}</span>
              <span class="text-foreground">{{ edgeKindLabel(e.kind, e.decal) }}</span>
            </dd>
          </div>
          <div v-if="selectedCellObjectCategory" class="flex items-center justify-between gap-4">
            <dt class="text-muted-foreground">Object</dt>
            <dd class="text-foreground">{{ stampLabel(manifest, selectedCellObjectCategory) }}</dd>
          </div>
          <div v-if="annotationText" class="flex items-center justify-between gap-4">
            <dt class="text-muted-foreground">Label</dt>
            <dd class="text-foreground">{{ annotationText }}</dd>
          </div>
          <div v-if="selectedCellLinkedNames.length">
            <dt class="text-muted-foreground mb-0.5">Linked</dt>
            <dd v-for="linkName in selectedCellLinkedNames" :key="linkName">{{ linkName }}</dd>
          </div>
        </dl>
      </template>
      <span v-else class="text-caption text-muted-foreground italic">
        Click a cell to see what is in it. Drag a box to pick what is inside it. Shift adds to a pick. Space+drag moves the map.
      </span>
    </template>

    <!-- A material region's boundary is editable independently of its optional walls. -->
    <CartographerGroundControls
      v-else-if="activeTool === 'select' && selectedGroundRegion"
      editing
      :selected="selectedGroundRegion"
      :wall-mode="selectedGroundRegion.walls.mode"
      @update:wall-mode="emit('update:groundWallMode', $event)"
      @update:name="emit('update:groundName', $event)"
      @delete="emit('deleteGroundRegion')"
    />

    <!-- Wall: what the tool paints, or the decal it sets on a wall. -->
    <template v-else-if="activeTool === 'wall'">
      <SegmentedControl
        :model-value="wallVisible === false ? 'hidden' : 'visible'"
        :options="WALL_VISIBILITY"
        size="xs"
        aria-label="New wall visibility"
        @update:model-value="emit('update:wallVisible', $event === 'visible')"
      />
      <CartographerWallKinds
        :model-value="activeWallKind"
        :options="WALL_KINDS"
        on-grid
        @update:model-value="$emit('update:activeWallKind', $event)"
      />
      <template v-if="activeWallKind === 'decal'">
        <template v-if="wallDecalCount > 0">
          <AppButton
            v-for="i in wallDecalCount"
            :key="i"
            variant="ghost"
            fill="muted"
            size="xs"
            :active="activeWallDecal === i - 1"
            :label="decalLabel(manifest, i - 1)"
            @click="$emit('update:activeWallDecal', i - 1)"
          />
        </template>
        <span v-else class="text-caption-sm text-muted-foreground italic">This pack has no wall decals.</span>
        <span class="text-caption-sm text-muted-foreground">Click a wall to dress it. Alt removes the decal.</span>
      </template>
      <span v-else class="text-caption-sm text-muted-foreground">Shift+click runs a straight wall from the last one.</span>
    </template>

    <!-- Select picked walls (a segment, or with Alt the whole wall), or a mix of walls, props and lights. -->
    <template v-else-if="activeTool === 'select' && wallRun">
      <CartographerWallRunSlip
        :run="wallRun"
        :refusal-reason="wallRefusal"
        @delete="emit('deleteWallRun')"
        @flip="emit('flipWallRun')"
      />
      <RotationControl
        v-if="wallRun.object"
        :model-value="wallRun.object.rotation"
        @update:model-value="emit('rotateSelected', $event)"
      />
      <SegmentedControl
        v-if="wallRun.items === undefined && wallRun.bones > 0"
        :model-value="selectedWallVisible === false ? 'hidden' : 'visible'"
        :options="WALL_VISIBILITY"
        size="xs"
        aria-label="Selected wall visibility"
        @update:model-value="emit('update:selectedWallVisible', $event === 'visible')"
      />
    </template>

    <!-- Angled wall: the kind it draws, and how a run is driven. -->
    <template v-else-if="activeTool === 'angledWall' || activeTool === 'freehandWall'">
      <SegmentedControl
        :model-value="wallVisible === false ? 'hidden' : 'visible'"
        :options="WALL_VISIBILITY"
        size="xs"
        aria-label="New wall visibility"
        @update:model-value="emit('update:wallVisible', $event === 'visible')"
      />
      <CartographerWallKinds
        :model-value="activeWallKind"
        :options="ANGLED_WALL_KINDS"
        @update:model-value="$emit('update:activeWallKind', $event)"
      />
      <span class="text-caption-sm text-muted-foreground">
        <template v-if="activeTool === 'freehandWall'">Drag along the wall in the picture. Let go and the line is fitted to a few smooth nodes you can move with Select. End on a wall, or on your own start, and it joins there.</template>
        <template v-else>Click to start, click to add points. A point snaps to the end of a wall already drawn. Click the first point to close the ring. Enter or a double-click ends the run, Esc drops it. Alt places a point freely.</template>
      </span>
      <AppButton
        v-if="canFindWalls"
        variant="ghost"
        fill="muted"
        size="xs"
        label="Find walls in the picture"
        @click="emit('find-walls')"
      />
    </template>

    <!-- Light: colour and reach of the next one, or of the one picked. -->
    <template v-else-if="activeTool === 'light' || (activeTool === 'select' && lightSelected)">
      <ColorInput
        :model-value="light.color"
        label="Colour"
        aria-label="Light colour"
        @update:model-value="emit('update:light', { color: $event })"
      />
      <label class="flex items-center gap-1.5">
        <span class="text-label text-muted-foreground">Bright ft</span>
        <AppInput
          :model-value="light.bright"
          :model-modifiers="{ number: true, lazy: true }"
          type="number"
          size="body-xs"
          class="w-16"
          aria-label="Bright light, in feet"
          @update:model-value="setReach('bright', $event)"
        />
      </label>
      <label class="flex items-center gap-1.5">
        <span class="text-label text-muted-foreground">Dim ft</span>
        <AppInput
          :model-value="light.dim"
          :model-modifiers="{ number: true, lazy: true }"
          type="number"
          size="body-xs"
          class="w-16"
          aria-label="Dim light, in feet"
          @update:model-value="setReach('dim', $event)"
        />
      </label>
      <SegmentedControl
        :model-value="lightMotion(light).kind"
        :options="LIGHT_MOTIONS"
        size="xs"
        aria-label="How the light moves"
        @update:model-value="emit('update:light', $event === 'flicker' ? { flicker: FLICKER_AMOUNT, pulse: undefined } : { pulse: PULSE_AMOUNT, flicker: undefined })"
      />
      <AppButton
        v-if="lightSelected"
        variant="destructive"
        size="xs"
        :icon="IconDelete"
        label="Delete"
        tooltip="Delete the selected light (Delete)"
        @click="emit('deleteLight')"
      />
      <span v-else class="text-caption-sm text-muted-foreground">Click the map to place. Click a light to move it. Alt places freely.</span>
    </template>

    <!-- Place: what is armed, how it is turned, and the way back to the catalogue. -->
    <template v-else-if="activeTool === 'place' || (activeTool === 'select' && selectedPlaced)">
      <template v-if="selectedPlaced">
        <span class="text-caption text-foreground">{{ selectedPlaced.name }}</span>
        <RotationControl :model-value="selectedPlaced.rotation" @update:model-value="emit('rotateSelected', $event)" />
        <AppButton
          variant="destructive"
          size="xs"
          :icon="IconDelete"
          label="Delete"
          tooltip="Delete the selected prop (Delete)"
          @click="emit('deleteSelected')"
        />
      </template>
      <template v-else>
        <template v-if="placeItem">
          <span class="flex size-9 shrink-0 items-center justify-center rounded-sm border border-border bg-card p-0.5">
            <PlaceItemThumb
              :item="placeItem"
              :runtime="runtime"
              :image-url="placeImageUrl"
              :footprint="placeFootprint"
            />
          </span>
          <span class="text-caption text-foreground">{{ placeLabel }}</span>
          <RotationControl :model-value="placeRotation" @update:model-value="emit('update:placeRotation', $event)" />
          <span class="text-caption-sm text-muted-foreground">Click the map to place. Esc puts it down.</span>
        </template>
        <span v-else class="text-caption text-muted-foreground italic">
          Nothing in hand. Pick one from the catalogue, or click a placed prop to move it.
        </span>
      </template>
      <AppButton
        v-if="activeTool === 'place' && !catalogueOpen"
        variant="ghost"
        fill="muted"
        size="xs"
        :icon="IconLibrary"
        label="Catalogue"
        tooltip="Open the catalogue of objects and props"
        @click="emit('openCatalogue')"
      />
    </template>

    <!-- Label: in one square, or lettered along a line. -->
    <template v-else-if="activeTool === 'annotate'">
      <SegmentedControl
        :model-value="labelMode"
        :options="LABEL_MODES"
        size="xs"
        aria-label="Label kind"
        @update:model-value="emit('update:labelMode', $event)"
      />
      <CartographerLineLabelSlip
        v-if="labelMode === 'line'"
        :selected="selectedLineLabel"
        :size="labelSize"
        :players="labelPlayers"
        :drawing="lineLabelDrawing"
        @edit="emit('editLineLabel', $event)"
        @commit="emit('commitLineLabel')"
        @delete="emit('deleteLineLabel')"
      />
      <template v-else-if="selectedCell">
        <AppInput
          ref="annotationInputEl"
          :model-value="annotationText"
          :aria-label="`Label for cell ${selectedCell[0]}, ${selectedCell[1]}`"
          placeholder="Enter label…"
          maxlength="32"
          size="body-xs"
          class="w-48"
          @update:model-value="$emit('update:annotationText', $event)"
        />
        <span class="text-caption-sm text-muted-foreground">Click another cell to move on.</span>
      </template>
      <span v-else class="text-caption text-muted-foreground italic">Click a cell to add a label.</span>
    </template>

    <!-- Link -->
    <template v-else-if="activeTool === 'link'">
      <template v-if="selectedCell">
        <div v-for="slot in linkSlots" :key="slot.key" class="flex items-center gap-1.5">
          <span class="text-label text-muted-foreground">{{ slot.label }}</span>
          <EntityCombobox
            class="w-40"
            :model-value="slot.value"
            :options="slot.options"
            :placeholder="slot.placeholder"
            @update:model-value="slot.update($event)"
          />
        </div>
      </template>
      <span v-else class="text-caption text-muted-foreground italic">Click a cell to attach entities.</span>
    </template>

    <!-- Room: the shape -->
    <template v-else-if="activeTool === 'template'">
      <AppButton
        v-for="shape in templateShapes"
        :key="shape.id"
        variant="ghost"
        fill="muted"
        size="xs"
        :active="activeTemplateShape === shape.id"
        @click="$emit('update:activeTemplateShape', shape.id)"
      >
        <span class="text-base leading-none">{{ shape.icon }}</span>
        <span>{{ shape.label }}</span>
      </AppButton>
      <span class="text-caption-sm text-muted-foreground">Click the centre, drag to size. Walls are added.</span>
    </template>

    <!-- Brush: size -->
    <template v-else-if="activeTool === 'brush'">
      <CartographerGroundControls
        :selected="selectedGroundRegion ?? null"
        :region-mode="brushRegionMode ?? 'new'"
        :category="brushCategory ?? 'floor'"
        :wall-mode="brushWallMode ?? 'none'"
        @update:region-mode="emit('update:brushRegionMode', $event)"
        @update:category="emit('update:brushCategory', $event)"
        @update:wall-mode="emit('update:brushWallMode', $event)"
      />
      <BrushSizeControl id="brush-size" :model-value="brushRadius" @update:model-value="$emit('update:brushRadius', $event)" />
      <span class="text-caption-sm text-muted-foreground">[ and ] resize.</span>
      <span class="text-caption-sm text-muted-foreground">Shift+click draws a straight line from where the last stroke ended.</span>
    </template>

    <!-- Rectangle: whether it walls itself in. -->
    <template v-else-if="activeTool === 'rect'">
      <AppCheckbox
        :model-value="rectWalls"
        label="Walls"
        size="sm"
        @update:model-value="$emit('update:rectWalls', $event)"
      />
      <span class="text-caption-sm text-muted-foreground">{{ HINTS.rect }}</span>
    </template>

    <!-- Everything else has nothing to set: one line says what a click does. -->
    <span v-else class="text-caption text-muted-foreground italic">{{ HINTS[activeTool] }}</span>
  </CartographerOptionsSlip>
</template>

<script setup lang="ts">
// The active tool's options, in the slip over the canvas (the inspector's per-tool
// sections, moved off a side column so the map keeps the width). Presentation only:
// MapWorkbench holds the state and computes the selected-cell summary.
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { FIRE_FLICKER, lightMotion, PULSE_GLOW } from "@/cartographer/public/lib/lights";
import AppInput from "@/components/common/controls/AppInput.vue";
import ColorInput from "@/components/common/controls/ColorInput.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import CartographerOptionsSlip from "@/cartographer/components/CartographerOptionsSlip.vue";
import RotationControl from "@/cartographer/components/RotationControl.vue";
import type { AppInputHandle } from "@/components/common/controls/fieldVariants";
import type { EdgeSegType, LineLabel } from "@/types/dungeonMap.types";
import { MAX_LIGHT_FEET, type PackCategory, type TileLight, type TilePackManifest } from "@/cartographer/public/lib/packSchema";
import { decalLabel, stampLabel } from "@/cartographer/lib/stampCategories";
import BrushSizeControl from "@/cartographer/components/BrushSizeControl.vue";
import { EDGE_KIND_LABEL, WALL_KINDS, type WallKind } from "@/cartographer/lib/wallKinds";
import type { PickedKind } from "@/cartographer/lib/boundEdit";
import CartographerWallKinds from "@/cartographer/components/CartographerWallKinds.vue";
import CartographerLineLabelSlip from "@/cartographer/components/CartographerLineLabelSlip.vue";
import type { LineLabelPatch } from "@/cartographer/composables/useLineLabelTool";
import type { LabelMode } from "@/cartographer/stores/ui";
import type { PlaceItem, Tool } from "@/cartographer/lib/tools";
import type { TilePackRuntime } from "@/cartographer/lib/packLoader";
import type { RailTool } from "@/cartographer/components/CartographerToolRail.vue";
import CartographerWallRunSlip from "@/cartographer/components/CartographerWallRunSlip.vue";
import CartographerGroundControls from "@/cartographer/components/CartographerGroundControls.vue";
import type { BrushRegionMode, GroundWallMode } from "@/types/dungeonMap.types";
import type { EditRefusal } from "@/cartographer/lib/wallEdit/edit";
import PlaceItemThumb from "@/cartographer/components/PlaceItemThumb.vue";
import { IconDelete, IconLibrary } from "@/lib/icons";

interface TemplateShape {
  id: string;
  label: string;
  icon: string;
}

interface EntityOption {
  id: string;
  name: string;
}

interface SelectedCellEdge {
  side: "N" | "E" | "S" | "W";
  kind: EdgeSegType;
  /** A `wallDecal` variant dressing a wall edge. */
  decal?: number;
}

const {
  light,
  selectedPlaced,
  lightSelected,
  wallRun,
  selectedGroundRegion,
  selectedCellFloor,
  selectedCellSolid,
  selectedCellEdges,
  selectedCellObjectCategory,
  annotationText,
  selectedCellLinkedNames,
  linkedNoteId,
  noteOptions,
  linkedEncounterId,
  encounterOptions,
  linkedTrapId,
  trapOptions,
  linkedFeatureId,
  featureOptions,
  labelMode = "cell",
  labelSize = 0.4,
  labelPlayers = true,
  selectedLineLabel = null,
  lineLabelDrawing = false,
} = defineProps<{
  /** The tool family's name ("Draw"). */
  title: string;
  /** What the family is for, or "erasing" while Alt inverts the armed tool. */
  caption?: string;
  /** The family's tools, for the slip's grid; it draws none for a family of one. */
  familyTools?: RailTool[];
  activeTool: Tool;
  /** What Place holds, or null for nothing; with its name and, for a prop, its picture and footprint. */
  placeItem: PlaceItem | null;
  placeLabel: string;
  placeImageUrl: string | null;
  placeFootprint: { w: number; h: number } | null;
  placeRotation: number;
  /** The placed prop that is selected: its name and rotation. */
  selectedPlaced: { name: string; rotation: number } | null;
  catalogueOpen: boolean;
  /** The active tile set's runtime, for an object's thumbnail. */
  runtime: TilePackRuntime | null;
  /** The active pack's manifest: its `labels` name stamps and decals. Null until a pack loads. */
  manifest: Pick<TilePackManifest, "labels"> | null;
  activeWallKind: WallKind;
  wallVisible?: boolean;
  /** The site has a picture with a lined-up grid, so its walls can be looked for (#1197). */
  canFindWalls?: boolean;
  selectedWallVisible?: boolean;
  activeWallDecal: number;
  wallDecalCount: number;
  selectedCell: [number, number] | null;
  /** Select: a read-only summary of the selected cell. */
  selectedCellFloor: boolean;
  selectedCellSolid: boolean;
  selectedCellEdges: SelectedCellEdge[];
  selectedCellObjectCategory: PackCategory | null;
  selectedCellLinkedNames: string[];
  annotationText: string;
  linkedNoteId: string;
  linkedEncounterId: string;
  linkedTrapId: string;
  linkedFeatureId: string;
  noteOptions: EntityOption[];
  encounterOptions: EntityOption[];
  trapOptions: EntityOption[];
  featureOptions: EntityOption[];
  activeTemplateShape: string;
  templateShapes: TemplateShape[];
  brushRadius: number;
  brushRegionMode?: BrushRegionMode;
  brushCategory?: "floor" | "terrainWater";
  brushWallMode?: GroundWallMode;
  selectedGroundRegion?: { id: string; name: string; walls: { mode: GroundWallMode } } | null;
  /** Rectangle: also wrap the perimeter in walls. */
  rectWalls: boolean;
  /** The Light tool's colour and reach: the picked light's, or what the next one will be. */
  light: TileLight;
  /** A placed light is picked, so the edits are to it and Delete takes it away. */
  lightSelected: boolean;
  /** Select picked walls: how many segments, nodes and doors; `items` when it also holds props or lights (null when none). */
  wallRun: (PickedKind & { bones: number; nodes: number; doors: number; items?: number; object?: { label: string; rotation: number } }) | null;
  /** Why the last wall edit was refused, if it was. */
  wallRefusal: EditRefusal | null;
  /** The Label tool (#1465): its mode, what the next name along a line is made with, and the picked one. */
  labelMode?: LabelMode;
  labelSize?: number;
  labelPlayers?: boolean;
  selectedLineLabel?: LineLabel | null;
  lineLabelDrawing?: boolean;
}>();

const emit = defineEmits<{
  "update:activeTool": [tool: Tool];
  deleteWallRun: [];
  flipWallRun: [];
  "update:placeRotation": [deg: number];
  rotateSelected: [deg: number];
  deleteSelected: [];
  openCatalogue: [];
  "update:activeWallKind": [kind: WallKind];
  "update:wallVisible": [visible: boolean];
  /** Look for the walls in the picture (#1197). */
  "find-walls": [];
  "update:selectedWallVisible": [visible: boolean];
  "update:activeWallDecal": [variant: number];
  "update:annotationText": [text: string];
  "update:linkedNoteId": [id: string];
  "update:linkedEncounterId": [id: string];
  "update:linkedTrapId": [id: string];
  "update:linkedFeatureId": [id: string];
  "update:activeTemplateShape": [shape: string];
  "update:brushRadius": [radius: number];
  "update:brushRegionMode": [mode: BrushRegionMode];
  "update:brushCategory": [category: "floor" | "terrainWater"];
  "update:brushWallMode": [mode: GroundWallMode];
  "update:groundWallMode": [mode: GroundWallMode];
  "update:groundName": [name: string];
  deleteGroundRegion: [];
  "update:rectWalls": [on: boolean];
  "update:light": [patch: Partial<TileLight>];
  deleteLight: [];
  "update:labelMode": [mode: LabelMode];
  editLineLabel: [patch: LineLabelPatch];
  commitLineLabel: [];
  deleteLineLabel: [];
}>();

const detailsOpen = ref(false);

/** An angled wall is a stroked line, so it has no decal kind. */
const ANGLED_WALL_KINDS = WALL_KINDS.filter((k) => k.value !== "decal");
const LABEL_MODES: { value: LabelMode; label: string }[] = [{ value: "cell", label: "In a square" }, { value: "line", label: "Along a line" }];
const WALL_VISIBILITY = [{ value: "visible", label: "Visible" }, { value: "hidden", label: "Hidden" }];
/** What the choice writes: how much brighter the light gets above its steady level, per `TileLight.flicker` / `pulse`. */
const FLICKER_AMOUNT = FIRE_FLICKER;
const PULSE_AMOUNT = PULSE_GLOW;
const LIGHT_MOTIONS = [{ value: "flicker", label: "Flicker" }, { value: "pulse", label: "Pulse" }];

/** Bright or dim feet, held to the rules' range and never both zero (a light with no reach is nothing). */
function setReach(field: "bright" | "dim", raw: string | number): void {
  const feet = Math.min(MAX_LIGHT_FEET, Math.max(0, Math.round(Number(raw))));
  if (!Number.isFinite(feet)) return;
  const other = field === "bright" ? light.dim : light.bright;
  if (feet === 0 && other === 0) return;
  emit("update:light", { [field]: feet });
}

/** Select picked a prop, a light or a wall run, so the slip shows that instead of a cell. */
const selectedPicked = computed(() => selectedPlaced !== null || lightSelected || wallRun !== null || selectedGroundRegion != null);

/** Tools with nothing to set: what a click does, in a line. */
const HINTS: Record<Tool, string> = {
  select: "",
  pan: "Drag to move the map. Space+drag or the middle button pans with any tool.",
  floor: "Drag to paint floor. Shift+click draws a straight line from the last cell. Alt erases.",
  terrain: "Paint water over the floor; a cell with no floor gets one. Shift+click draws a straight line from the last cell. Alt erases the water and keeps the floor.",
  eraser: "Drag to take out floor, walls and objects.",
  wall: "",
  angledWall: "",
  freehandWall: "",
  light: "",
  door: "Click a wall edge to add a door; click a door to open or close it. Right-click removes it.",
  solid: "Paint thick, full-cell rock. Shift+click draws a straight line from the last cell. Alt erases.",
  place: "",
  rect: "Drag a rectangle of floor. Shift makes it square. Alt erases.",
  line: "Drag a straight run of floor. Shift snaps to 45°. Alt erases.",
  fill: "Click to flood-fill a floor region.",
  wrap: "Click a floor region to wall every edge that faces empty space.",
  annotate: "",
  link: "",
  template: "",
  brush: "",
};

function edgeKindLabel(kind: SelectedCellEdge["kind"], decal: number | undefined): string {
  return decal === undefined ? EDGE_KIND_LABEL[kind] : `${EDGE_KIND_LABEL[kind]} (decal)`;
}

/** The one-line form of what the Select summary lists below it. */
const cellSummary = computed(() => {
  const parts: string[] = [];
  if (selectedCellFloor) parts.push("floor");
  if (selectedCellSolid) parts.push("rock");
  if (selectedCellEdges.length) parts.push(`${selectedCellEdges.length} edge${selectedCellEdges.length === 1 ? "" : "s"}`);
  if (selectedCellObjectCategory) parts.push("object");
  if (annotationText) parts.push(`"${annotationText}"`);
  if (selectedCellLinkedNames.length) parts.push(`${selectedCellLinkedNames.length} link${selectedCellLinkedNames.length === 1 ? "" : "s"}`);
  return parts.length ? parts.join(", ") : "empty";
});

// #804: a cell can carry a trap or feature as well as a note and an encounter, and
// draws a glyph for each; `CellMetadata` held both fields long before anything could set them.
const linkSlots = computed(() => [
  { key: "note", label: "Note", value: linkedNoteId, options: noteOptions, placeholder: "Search notes…", update: (id: string) => emit("update:linkedNoteId", id) },
  { key: "encounter", label: "Encounter", value: linkedEncounterId, options: encounterOptions, placeholder: "Search encounters…", update: (id: string) => emit("update:linkedEncounterId", id) },
  { key: "trap", label: "Trap", value: linkedTrapId, options: trapOptions, placeholder: "Search traps…", update: (id: string) => emit("update:linkedTrapId", id) },
  { key: "feature", label: "Feature", value: linkedFeatureId, options: featureOptions, placeholder: "Search features…", update: (id: string) => emit("update:linkedFeatureId", id) },
]);

const annotationInputEl = ref<AppInputHandle | null>(null);
defineExpose({ annotationInputEl });
</script>
