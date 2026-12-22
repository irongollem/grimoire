<template>
  <svg
    :viewBox="viewBoxAttr"
    preserveAspectRatio="xMidYMid meet"
    class="w-full h-auto rounded-md"
    aria-hidden="true"
  >
    <defs>
      <!-- The feather (#884, wave 4, S12): fully opaque at the shared edge,
           fading to transparent half a cell into the revealed floor — never
           the other way round. One gradient per side; `gradientUnits`
           defaults to objectBoundingBox, so each is reused unscaled for
           every rect regardless of its own position/size. -->
      <linearGradient id="fog-feather-top" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" :stop-color="fogColor" :stop-opacity="baseAlpha" />
        <stop offset="1" :stop-color="fogColor" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="fog-feather-bottom" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" :stop-color="fogColor" :stop-opacity="baseAlpha" />
        <stop offset="1" :stop-color="fogColor" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="fog-feather-left" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" :stop-color="fogColor" :stop-opacity="baseAlpha" />
        <stop offset="1" :stop-color="fogColor" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="fog-feather-right" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0" :stop-color="fogColor" :stop-opacity="baseAlpha" />
        <stop offset="1" :stop-color="fogColor" stop-opacity="0" />
      </linearGradient>
      <!-- The explored floor as one shape: a room's outline where it has one, its squares where it does not. What
           is drawn over the floor (texture, grid, zones) is cut to it, so a curved wall is not poked through by
           the squares along it. -->
      <clipPath id="plan-floor">
        <path v-for="(d, i) in floorRingPaths" :key="`clip-ring-${i}`" :d="d" />
        <rect v-for="(r, i) in floorRects" :key="`clip-rect-${i}`" :x="r.x" :y="r.y" :width="r.w" :height="r.h" />
      </clipPath>
    </defs>

    <rect
      :x="viewBox.minX"
      :y="viewBox.minY"
      :width="viewBox.width"
      :height="viewBox.height"
      :fill="fogColor"
      :fill-opacity="baseAlpha"
    />

    <!-- Floor: only explored cells get one at all — a glimpsed footprint has
         nothing under it, which is the whole point of frame 16. -->
    <path v-for="(d, i) in floorRingPaths" :key="`floor-ring-${i}`" :d="d" fill="#3b332a" />
    <rect v-for="(r, i) in floorRects" :key="`floor-${i}`" :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="#3b332a" />
    <g clip-path="url(#plan-floor)">
    <rect
      v-for="(r, i) in textureRects"
      :key="`texture-${i}`"
      :x="r.x + TEXTURE_INSET"
      :y="r.y + TEXTURE_INSET"
      :width="1 - 2 * TEXTURE_INSET"
      :height="1 - 2 * TEXTURE_INSET"
      :rx="TEXTURE_RADIUS"
      fill="#463c31"
      opacity="0.5"
    />
    <rect
      v-for="(r, i) in exploredRects"
      :key="`grid-${i}`"
      :x="r.x"
      :y="r.y"
      :width="r.w"
      :height="r.h"
      fill="none"
      stroke="rgba(255,255,255,.10)"
      :stroke-width="GRID_WIDTH"
    />
    </g>

    <!-- Zones: DM-visible cells only, already clipped to explored ground by
         the RPC — nothing here needs a second clip. -->
    <g v-for="(zone, zi) in zoneLayers" :key="`zone-${zi}`" clip-path="url(#plan-floor)">
      <rect
        v-for="(r, ri) in zone.rects"
        :key="`zone-${zi}-${ri}`"
        :x="r.x"
        :y="r.y"
        :width="r.w"
        :height="r.h"
        :fill="zone.style.fill"
      />
      <path :d="zone.outline" fill="none" :stroke="zone.style.stroke" :stroke-width="ZONE_OUTLINE_WIDTH" :stroke-dasharray="ZONE_DASH" />
    </g>

    <!-- Glimpsed footprints: outline only, no floor, no name — "a room, that way." -->
    <g v-for="(g, gi) in glimpsedLayers" :key="`glimpse-${gi}`">
      <path v-if="g.ringPath" :d="g.ringPath" fill="rgba(255,255,255,.02)" />
      <rect
        v-for="(r, ri) in g.rects"
        :key="`glimpse-fill-${gi}-${ri}`"
        :x="r.x"
        :y="r.y"
        :width="r.w"
        :height="r.h"
        fill="rgba(255,255,255,.02)"
      />
      <path :d="g.outline" fill="none" stroke="rgba(180,165,140,.34)" :stroke-width="GLIMPSED_OUTLINE_WIDTH" :stroke-dasharray="GLIMPSED_DASH" />
    </g>

    <path :d="exploredOutline" fill="none" stroke="#8a7a63" :stroke-width="EXPLORED_OUTLINE_WIDTH" stroke-linecap="square" />
    <path v-for="(d, i) in floorRingPaths" :key="`outline-ring-${i}`" :d="d" fill="none" stroke="#8a7a63" :stroke-width="EXPLORED_OUTLINE_WIDTH" stroke-linejoin="round" />

    <!-- The feather itself: a thin gradient darkening on the REVEALED side
         of every explored cell's border with an unrevealed neighbour,
         drawn over the floor so it reads as the fog softening inward
         rather than a hard line at the outline above. -->
    <rect
      v-for="(f, fi) in featherRects"
      :key="`feather-${fi}`"
      :x="f.x"
      :y="f.y"
      :width="f.w"
      :height="f.h"
      :fill="`url(#fog-feather-${f.side})`"
    />

    <!-- Doors: only ones the party has stood beside carry an edge key at
         all (see `get_player_visible_site_state`) — a secret, unfound door
         is never in `plan.ways` in the first place. -->
    <line
      v-for="(door, di) in doorSegments"
      :key="`door-${di}`"
      :x1="door.x1"
      :y1="door.y1"
      :x2="door.x2"
      :y2="door.y2"
      stroke="#e7d9bd"
      :stroke-width="door.width"
    />

    <path v-if="litOutline" :d="litOutline" fill="none" stroke="#c9962e" :stroke-width="EXPLORED_OUTLINE_WIDTH" stroke-linejoin="round" data-testid="lit-room" />

    <g v-for="space in labeledSpaces" :key="`label-${space.id}`">
      <text
        :x="space.x"
        :y="space.y"
        class="font-cinzel"
        :font-size="NAME_FONT_SIZE"
        font-weight="700"
        fill="#fdf6e6"
        stroke="#0b0907"
        :stroke-width="LABEL_STROKE_WIDTH"
        paint-order="stroke"
        text-anchor="middle"
        dominant-baseline="middle"
      >{{ space.name }}</text>
      <text
        v-if="space.statusLine"
        :x="space.x"
        :y="space.y + STATUS_LINE_OFFSET"
        class="font-fell"
        :font-size="STATUS_FONT_SIZE"
        fill="#c9bfae"
        stroke="#0b0907"
        :stroke-width="LABEL_STROKE_WIDTH"
        paint-order="stroke"
        text-anchor="middle"
        dominant-baseline="middle"
      >{{ space.statusLine }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
/**
 * The composed player plan itself (#868 story S9, frame 16 "Fog and player
 * view" of `atlas/Sites & Cartographer.html`). Pure render of a
 * `PlayerSitePlan` document — every pixel comes from `plan.spaces` /
 * `glimpsed` / `ways` / `zones`, never from a baked map image. That is the
 * frame's "one honest limit" closing: the old widget drew the DM's picture
 * and shaded it, which meant everything under the shade — every door, the
 * secret one included, every unexplored wall — sat in the payload whether
 * or not the party had earned it. This component cannot leak that, because
 * it is never sent it.
 *
 * Colours and relative stroke weights are the frame's own `sa-plan.js`
 * `player`-mode values. Its canvas draws at a fixed pixel scale; this SVG
 * has none (`planViewBox` sizes itself to whatever the site's own cells
 * measure), so every width below is expressed as a fraction of one grid
 * cell via `CELL_PX` — a nominal "cell = 40px" reference used only to keep
 * the frame's relative weights (outline 5 vs glimpsed 2 vs door 8) intact
 * at any actual render size, not to reproduce its literal pixel figures.
 *
 * `aria-hidden`: the room list under this component (`PlayerSiteMap.vue`)
 * is the accessible record of the same facts in words; this SVG is a visual
 * supplement to it, not a second source of truth a screen reader needs to
 * parse.
 *
 * The feather (#884, wave 4, S12) and the `opaque` prop below implement the
 * same fog treatment as `BattleMapFogLayer.vue`, at room resolution instead
 * of cell resolution — "two resolutions of one layer, not two features."
 * `opaque` defaults to true (a player's own view, per the maintainer's
 * ruling: fully black, edge to edge, right up to the feather); the Play map (`PlayMap`)
 * passes `false` for the DM's own translucent hint — "a hint, never a wall."
 */
import { computed } from "vue";
import { featherEdges, featherRect } from "@/lib/battlemap/fogMask";
import { doorSegment } from "@/lib/locations/doors";
import { cellsRects, centroid, outlinePath, planViewBox, textureCells as pickTextureCells, waySegment } from "@/lib/locations/planSvg";
import type { PlayerSitePlan } from "@/composables/locations/usePlayerVisibleSiteState";
import type { CellKey } from "@/types/dungeonMap.types";
import { ringPathD, usableRing } from "@/lib/map/regionShape";
import type { ZoneKind } from "@/types/locationMapRegion.types";

const { plan, opaque = true, litSpaceId = null } = defineProps<{
  plan: PlayerSitePlan;
  /** False renders the same fog translucently instead of solid black — the
   *  DM's own "hint, never a wall" view of what the party has explored. */
  opaque?: boolean;
  /** The room to pick out (the Atlas, when the place on the table is one). One the party has not walked is not drawn. */
  litSpaceId?: string | null;
}>();

const fogColor = "#0b0907";
/** Matches `BattleMapFogLayer.vue`'s own translucent alpha, so a DM sees the
 *  same darkness whichever resolution the fog happens to be drawn at. */
const baseAlpha = computed(() => (opaque ? 1 : 0.55));

const CELL_PX = 40;
const px = (n: number) => n / CELL_PX;

const GRID_WIDTH = px(1);
const EXPLORED_OUTLINE_WIDTH = px(5);
const GLIMPSED_OUTLINE_WIDTH = px(2);
const GLIMPSED_DASH = `${px(5)} ${px(6)}`;
const ZONE_OUTLINE_WIDTH = px(2.5);
const ZONE_DASH = `${px(7)} ${px(5)}`;
const DOOR_WIDTH = px(8);
const ARCH_WIDTH = px(6);
const TEXTURE_INSET = 0.15;
const TEXTURE_RADIUS = 0.06;
const NAME_FONT_SIZE = px(12.5);
const STATUS_FONT_SIZE = px(9);
const STATUS_LINE_OFFSET = px(15);
const LABEL_STROKE_WIDTH = px(2.5);

const ZONE_STYLES: Record<ZoneKind, { fill: string; stroke: string }> = {
  terrain: { fill: "rgba(56,189,248,.30)", stroke: "rgba(56,189,248,.85)" },
  hazard: { fill: "rgba(251,146,60,.32)", stroke: "rgba(251,146,60,.9)" },
  light: { fill: "rgba(139,92,246,.30)", stroke: "rgba(167,139,250,.9)" },
  trigger: { fill: "rgba(244,63,94,.30)", stroke: "rgba(244,63,94,.9)" },
  marker: { fill: "rgba(120,113,108,.30)", stroke: "rgba(168,162,158,.85)" },
  entrance: { fill: "rgba(120,113,108,.30)", stroke: "rgba(168,162,158,.85)" },
};

/** Every cell any explored space carries, across all its traced shapes. */
const exploredCells = computed<CellKey[]>(() => plan.spaces.flatMap((s) => s.cells));

const viewBox = computed(
  () =>
    planViewBox([exploredCells.value, ...plan.glimpsed.map((g) => g.cells)]) ?? {
      minX: 0,
      minY: 0,
      width: 1,
      height: 1,
    },
);
const viewBoxAttr = computed(() => `${viewBox.value.minX} ${viewBox.value.minY} ${viewBox.value.width} ${viewBox.value.height}`);

/** Rooms the walls gave an outline to are drawn along it; the rest by their squares. */
const outlinedSpaces = computed(() => plan.spaces.filter((s) => usableRing(s.vertices) !== null));
const squareSpaceCells = computed<CellKey[]>(() => plan.spaces.filter((s) => usableRing(s.vertices) === null).flatMap((s) => s.cells));
const floorRingPaths = computed(() => outlinedSpaces.value.map((s) => ringPathD(usableRing(s.vertices)!)));

const floorRects = computed(() => cellsRects(squareSpaceCells.value));
const exploredRects = computed(() => cellsRects(exploredCells.value));
const textureRects = computed(() => cellsRects(pickTextureCells(exploredCells.value)));
const exploredOutline = computed(() => outlinePath(squareSpaceCells.value));

/** One feather rect (unit-cell space: `cellPx: 1, origin: 0,0`, matching
 *  every other geometry helper in this file) per explored cell's border
 *  with a cell outside `exploredCells` — glimpsed or fully unrevealed alike,
 *  since `featherEdges` only ever asks "is the neighbour in this set." */
const exploredCellSet = computed(() => new Set(exploredCells.value));
// A room with an outline has no square edge to soften; its curve stays a hard line.
const outlinedCells = computed(() => new Set(outlinedSpaces.value.flatMap((s) => s.cells)));
const featherRects = computed(() =>
  featherEdges(exploredCellSet.value)
    .filter((edge) => !outlinedCells.value.has(`${edge.cellX},${edge.cellY}`))
    .map((edge) => ({ ...featherRect(edge, 1, 0, 0), side: edge.side })),
);

const glimpsedLayers = computed(() =>
  plan.glimpsed.map((g) => ({
    ringPath: usableRing(g.vertices) ? ringPathD(usableRing(g.vertices)!) : null,
    rects: usableRing(g.vertices) ? [] : cellsRects(g.cells),
    outline: usableRing(g.vertices) ? ringPathD(usableRing(g.vertices)!) : outlinePath(g.cells),
  })),
);

const litOutline = computed(() =>
  plan.spaces
    .filter((s) => s.space_location_id === litSpaceId)
    .map((s) => (usableRing(s.vertices) ? ringPathD(usableRing(s.vertices)!) : outlinePath(s.cells)))
    .join(" "),
);

const zoneLayers = computed(() =>
  plan.zones.map((zone) => ({
    rects: cellsRects(zone.cells),
    outline: outlinePath(zone.cells),
    style: ZONE_STYLES[zone.zone_kind],
  })),
);

const doorSegments = computed(() =>
  plan.ways
    .flatMap((way) => {
      const line = doorSegment(way);
      if (!line) return [];
      return [{ ...waySegment(line), width: way.door_kind === "arch" ? ARCH_WIDTH : DOOR_WIDTH }];
    }),
);

/** One label per room, at the centroid of all its traced shapes combined —
 *  a room split across several shapes still gets exactly one name. */
const labeledSpaces = computed(() => {
  const byId = new Map<string, { name: string; cells: CellKey[]; isCleared: boolean; isLooted: boolean }>();
  for (const space of plan.spaces) {
    const existing = byId.get(space.space_location_id);
    if (existing) existing.cells.push(...space.cells);
    else byId.set(space.space_location_id, { name: space.name, cells: [...space.cells], isCleared: space.is_cleared, isLooted: space.is_looted });
  }
  return [...byId.entries()].map(([id, room]) => {
    const [x, y] = centroid(room.cells) ?? [0, 0];
    const statusLine =
      room.isCleared && room.isLooted ? "Cleared · Looted" : room.isCleared ? "Cleared" : room.isLooted ? "Looted" : null;
    return { id, name: room.name, x, y, statusLine };
  });
});
</script>
