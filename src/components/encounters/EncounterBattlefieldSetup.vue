<template>
  <details class="rounded-lg border border-border bg-card" open>
    <summary class="cursor-pointer px-5 py-4 flex items-center justify-between gap-3">
      <div>
        <h2 class="text-heading-sm font-bold text-foreground tracking-wider uppercase">Battlefield Setup</h2>
        <p class="text-caption text-muted-foreground mt-1">
          Place enemy tokens on the battle map ahead of time. Their starting cells are saved with
          the encounter and seeded into the runner when combat starts.
        </p>
      </div>
      <span v-if="!isReady" class="text-caption text-ink-caution/80 italic">
        {{ readinessHint }}
      </span>
    </summary>

    <div class="px-5 pb-5">
      <p v-if="!isReady" class="text-body text-muted-foreground italic">
        {{ readinessHint }}
      </p>

      <div v-else class="flex flex-col gap-2">
        <div class="flex items-center gap-2 text-caption text-muted-foreground">
          <span>{{ tokenCount }} token{{ tokenCount === 1 ? "" : "s" }}</span>
          <span class="text-muted-foreground/40">·</span>
          <button
            type="button"
            class="text-label text-muted-foreground hover:text-foreground transition-colors"
            @click="clearPositions"
          >
            Clear all placements
          </button>
        </div>

        <div
          ref="canvasHost"
          class="relative w-full bg-muted rounded-md overflow-hidden select-none"
          style="aspect-ratio: 16 / 9; min-height: 24rem;"
          @wheel.prevent="onWheel"
          @pointerdown="startPan"
          @pointermove="continuePan"
          @pointerup="endPan"
          @pointercancel="endPan"
          @pointerleave="endPan"
        >
          <svg
            v-if="imageReady"
            class="map-svg absolute inset-0 w-full h-full"
            :viewBox="`0 0 ${hostW} ${hostH}`"
            preserveAspectRatio="none"
          >
            <image
              v-if="shownImageUrl"
              :href="shownImageUrl"
              :x="panX"
              :y="panY"
              :width="imageNaturalW * scale"
              :height="imageNaturalH * scale"
            />
            <line
              v-for="(x, i) in gridVerticals"
              :key="`v-${i}`"
              :x1="x"
              :y1="0"
              :x2="x"
              :y2="hostH"
              stroke="#000"
              :stroke-opacity="gridStrokeOpacity"
              stroke-width="1"
            />
            <line
              v-for="(y, i) in gridHorizontals"
              :key="`h-${i}`"
              :x1="0"
              :y1="y"
              :x2="hostW"
              :y2="y"
              stroke="#000"
              :stroke-opacity="gridStrokeOpacity"
              stroke-width="1"
            />
          </svg>

          <BattleMapTokenLayer
            v-if="imageReady && cellPx > 0"
            :host-w="hostW"
            :host-h="hostH"
            :cell-px="cellPx"
            :origin-x="gridOrigin.x"
            :origin-y="gridOrigin.y"
            :combatants="previewCombatants"
            :factions="factions"
            :monsters="monsters"
            :npcs="npcs"
            :on-position-change="onTokenMoved"
          />

          <img
            v-if="surface?.imageUrl && !imageReady"
            :src="surface.imageUrl"
            class="hidden-loader"
            @load="onImageLoad"
          />
        </div>
      </div>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed, watch } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { useLocationBattleSurface } from "@/composables/encounters/useEncounterRoom";
import { useMapCanvas } from "@/composables/encounters/useMapCanvas";
import { sizeToFootprint } from "@/lib/battlemap/tokenFootprint";
import { hasAnyMapLayer } from "@/lib/locations/mapStack";
import { isInteriorType } from "@/lib/locations/tiers";
import { DEFAULT_GRID_OPACITY } from "@/types/location.types";
import {
  cellSizeInDisplay,
  gridLinePositions,
  gridOriginInDisplay,
} from "@/lib/battlemap/battleMapGeometry";
import BattleMapTokenLayer from "@/components/encounters/BattleMapTokenLayer.vue";
import type { CombatantDef, FactionDef, RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";

const props = defineProps<{
  locationId: string | null;
  combatants: CombatantDef[];
  factions: FactionDef[];
  monsters: Monster[];
  npcs: NpcListRow[];
}>();

const emit = defineEmits<{
  "update:combatants": [combatants: CombatantDef[]];
}>();

// Resolved the same way the Play screen resolves it: a room
// with no map of its own places tokens on its site's published plan instead
// of staying disabled, because that plan — not the room's own (absent)
// map_url — is what combat actually draws (epic #868, frame 13).
const locationIdRef = computed(() => props.locationId ?? "");
const { location, surface } = useLocationBattleSurface(locationIdRef);
// Hide AI art (#1178): the plan and grid stay, the picture under them goes. The hidden loader below still measures it.
const { shownArt } = useHideAiArt();
const shownImageUrl = computed(() => shownArt(surface.value?.imageUrl));

// Any place with a calibrated grid can be played (#1125 decision 14): a resolved surface is enough.
const isReady = computed(() => !!surface.value);
const readinessHint = computed(() => {
  if (!props.locationId) return "Pick a place whose map has its grid lined up to enable placement.";
  if (!location.value) return "Loading location…";
  const s = surface.value;
  if (!s) {
    // Check the map stack first: an interior space (room or grounds — #886)
    // can carry its own uncalibrated Picture or Drawing even while its
    // site's plan is also uncalibrated — that needs "calibrate", not "no
    // map of its own", since the room does have one. `isInteriorType` is
    // the single reader of that distinction.
    if (isInteriorType(location.value.location_type)) {
      return hasAnyMapLayer(location.value)
        ? "This room's map has no grid yet. Line up its grid from the room's Map tab in the Atlas to enable placement."
        : "This room has no map of its own, and its site's map has no grid either.";
    }
    return hasAnyMapLayer(location.value)
      ? "Line up the grid on this place's map (its Map tab in the Atlas) to enable placement."
      : "The linked location has no map.";
  }
  return "";
});

// ── Synthetic combatants for the placement preview ────────────────────────

// Each CombatantDef × count produces one preview token. instance_id mirrors
// what the runner will use (`m-{def.id}-{i}` / `n-{def.id}-{i}`) so the
// position can be written back into the corresponding def slot on drop.
const previewCombatants = computed<RunCombatant[]>(() => {
  const out: RunCombatant[] = [];
  for (const def of props.combatants) {
    if (def.monster_id) {
      const monster = props.monsters.find((m) => m.id === def.monster_id);
      if (!monster) continue;
      for (let i = 0; i < def.count; i++) {
        const displayName =
          def.count > 1
            ? `${def.custom_name || monster.name} ${i + 1}`
            : def.custom_name || monster.name;
        out.push({
          instance_id: `m-${def.id}-${i}`,
          type: "monster",
          name: displayName,
          faction_id: def.faction_id,
          initiative: null,
          hp: 1,
          max_hp: 1,
          ac: "",
          conditions: [],
          curses: [],
          death_saves: { successes: 0, failures: 0 },
          monster_id: monster.id,
          def_id: def.id,
          dex_mod: 0,
          portrait_url: monster.image_url ?? null,
          portrait_focal_point: monster.portrait_focal_point ?? null,
          position: def.starting_positions?.[i] ?? null,
          size: monster.size,
          footprint: sizeToFootprint(monster.size),
        });
      }
    } else if (def.npc_id) {
      const npc = props.npcs.find((n) => n.id === def.npc_id);
      if (!npc) continue;
      for (let i = 0; i < def.count; i++) {
        const displayName =
          def.count > 1
            ? `${def.custom_name || npc.name} ${i + 1}`
            : def.custom_name || npc.name;
        out.push({
          instance_id: `n-${def.id}-${i}`,
          type: "monster",
          name: displayName,
          faction_id: def.faction_id,
          initiative: null,
          hp: 1,
          max_hp: 1,
          ac: "",
          conditions: [],
          curses: [],
          death_saves: { successes: 0, failures: 0 },
          npc_id: npc.id,
          def_id: def.id,
          dex_mod: 0,
          portrait_url: npc.portrait_url ?? null,
          portrait_focal_point: npc.portrait_focal_point ?? null,
          position: def.starting_positions?.[i] ?? null,
          size: npc.size,
          footprint: sizeToFootprint(npc.size),
        });
      }
    }
  }
  return out;
});

const tokenCount = computed(() => previewCombatants.value.length);

function onTokenMoved(instanceId: string, position: { x: number; y: number }) {
  // instance_id is "{m|n}-{def.id}-{index}". Extract def_id + index and patch
  // the matching def's starting_positions array.
  const match = instanceId.match(/^[mn]-(.+)-(\d+)$/);
  if (!match) return;
  const [, defId, idxStr] = match;
  const idx = Number(idxStr);
  const next = props.combatants.map((def) => {
    if (def.id !== defId) return def;
    const positions = [...(def.starting_positions ?? [])];
    while (positions.length < def.count) positions.push(null);
    positions[idx] = position;
    return { ...def, starting_positions: positions };
  });
  emit("update:combatants", next);
}

function clearPositions() {
  emit(
    "update:combatants",
    props.combatants.map((def) =>
      def.starting_positions ? { ...def, starting_positions: undefined } : def,
    ),
  );
}

// ── Map canvas (pan/zoom/grid via shared composable) ─────────────────────

const {
  canvasHost,
  hostW,
  hostH,
  imageNaturalW,
  imageNaturalH,
  imageReady,
  panX,
  panY,
  scale,
  onImageLoad,
  onWheel,
  startPan,
  continuePan,
  endPan,
} = useMapCanvas();

const cellPx = computed(() =>
  surface.value
    ? cellSizeInDisplay({
        imageNaturalWidth: imageNaturalW.value,
        cellsPerImageWidth: surface.value.calibration.cells_per_image_width,
        scale: scale.value,
      })
    : 0,
);
const gridOrigin = computed(() =>
  surface.value
    ? gridOriginInDisplay({
        panX: panX.value,
        panY: panY.value,
        scale: scale.value,
        imageNaturalWidth: imageNaturalW.value,
        imageNaturalHeight: imageNaturalH.value,
        originXPct: surface.value.calibration.origin_x_pct,
        originYPct: surface.value.calibration.origin_y_pct,
      })
    : { x: 0, y: 0 },
);
const gridVerticals = computed(() =>
  cellPx.value > 0 ? gridLinePositions(gridOrigin.value.x, hostW.value, cellPx.value) : [],
);
const gridHorizontals = computed(() =>
  cellPx.value > 0 ? gridLinePositions(gridOrigin.value.y, hostH.value, cellPx.value) : [],
);
const gridStrokeOpacity = computed(
  () => surface.value?.calibration.grid_opacity ?? DEFAULT_GRID_OPACITY,
);

// Reset imageReady when the resolved map's image changes so a different map
// (including switching between a room's own map and its site's plan, or
// between a Picture and a Drawing) re-fits and re-renders cleanly.
watch(
  () => surface.value?.imageUrl,
  () => {
    imageReady.value = false;
  },
);
</script>

<style scoped>
.map-svg {
  user-select: none;
}

.hidden-loader {
  position: absolute;
  width: 0.0625rem;
  height: 0.0625rem;
  opacity: 0;
  pointer-events: none;
}
</style>
