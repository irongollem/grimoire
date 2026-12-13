<template>
  <PanelField label="Edges">
    <SegmentedControl :model-value="edgeStyle" :options="EDGE_STYLES" size="xs" wrap @update:model-value="change(setEdgeStyle(settings, $event))" />
  </PanelField>
  <div class="grid grid-cols-4 gap-2" role="group" aria-label="Which sides">
    <AppCheckbox
      v-for="side in PAPER_SIDES"
      :key="side"
      size="sm"
      :label="SIDE_LABELS[side]"
      :model-value="sides[side]"
      @update:model-value="change(toggleEdgeSide(settings, side))"
    />
  </div>
  <p class="text-caption italic text-muted-foreground">{{ sidesHint }}</p>
  <PanelRange
    v-for="slider in edgeSlidersFor(edgeStyle)"
    :key="slider"
    :label="SLIDER_LABELS[slider]"
    :model-value="Math.round(edgeSliderValue(settings, slider) * 100)"
    :min="0"
    :max="100"
    @update:model-value="change(setEdgeSlider(settings, slider, $event / 100))"
  />

  <PanelField label="Colour">
    <SegmentedControl :model-value="colourValue" :options="COLOUR_PRESETS" size="xs" wrap @update:model-value="change(setColourPreset(settings, $event))" />
  </PanelField>
  <PanelRange
    label="Warmth"
    :model-value="toPanel(gradeValue(settings, 'temperature'))"
    :min="0"
    :max="100"
    @update:model-value="change(setGradeValue(settings, 'temperature', fromPanel($event)))"
  />
  <PanelRange
    label="Contrast"
    :model-value="toPanel(gradeValue(settings, 'contrast'))"
    :min="0"
    :max="100"
    @update:model-value="change(setGradeValue(settings, 'contrast', fromPanel($event)))"
  />

  <PanelRange
    label="Vignette"
    :model-value="Math.round(vignetteStrength(settings) * 100)"
    :min="0"
    :max="100"
    @update:model-value="change(setVignetteStrength(settings, $event / 100))"
  />

  <p class="text-label-lg font-bold uppercase text-muted-foreground">Paper wash</p>
  <IlluminateWashPanel
    :wash="wash"
    @on="change(setWashOn(settings, freshSeed()))"
    @side="change(setWashSide(settings, $event, freshSeed()))"
    @field="(field, value) => change(setWashField(settings, field, value, freshSeed()))"
    @repaint="change(repaintWash(settings, freshSeed()))"
    @remove="change(removeWash(settings))"
  />
</template>

<script setup lang="ts">
/**
 * The quick edits for a picture's recipe (#1176 frame 11): edges, colour, vignette and the paper
 * wash. A choice reads the recipe, changes one step and emits the new recipe; nothing is kept
 * here, so the workbench shows exactly what was set and the other way round. The host owns the
 * shell around it (a panel section, a reset button) and what a changed recipe is written to.
 */
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import PanelField from "@/components/common/controls/PanelField.vue";
import PanelRange from "@/components/common/controls/PanelRange.vue";
import {
  COLOUR_PRESETS,
  EDGE_STYLES,
  colourPresetOf,
  edgeSidesOf,
  edgeSliderValue,
  edgeSlidersFor,
  edgeStyleOf,
  gradeValue,
  setColourPreset,
  setEdgeSlider,
  setEdgeStyle,
  setGradeValue,
  setVignetteStrength,
  toggleEdgeSide,
  vignetteStrength,
  type EdgeSlider,
} from "@/illuminator/lib/recipeEdits";
import IlluminateWashPanel from "@/illuminator/components/IlluminateWashPanel.vue";
import { removeWash, repaintWash, setWashField, setWashOn, setWashSide, washOf } from "@/illuminator/lib/washEdits";
import { PAPER_SIDES, type PaperSide } from "@/illuminator/lib/tornPaper";
import type { IlluminateSettings } from "@/illuminator/public/lib/treatment";

const { settings } = defineProps<{
  /** The picture's recipe, or null for an untreated picture. */
  settings: IlluminateSettings | null;
}>();

const emit = defineEmits<{
  change: [settings: IlluminateSettings];
}>();

const SIDE_LABELS: Record<PaperSide, string> = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" };
const SLIDER_LABELS: Record<EdgeSlider, string> = { roughness: "Roughness", depth: "Depth", fibres: "Fibres", shadow: "Lift shadow" };

const wash = computed(() => washOf(settings));
const edgeStyle = computed(() => edgeStyleOf(settings));
const sides = computed(() => edgeSidesOf(settings));
// A grade that no chip names (set by hand in the workbench) lights no chip.
const colourValue = computed(() => colourPresetOf(settings));

const sidesHint = computed(() => {
  const n = PAPER_SIDES.filter((s) => sides.value[s]).length;
  if (edgeStyle.value === "straight") return "Tick a side to tear it.";
  return n === 4 ? "Tick a side to keep it straight. All four are torn." : `Tick a side to tear or keep it. ${n} of 4 are torn.`;
});

// Warmth and Contrast run -1 to +1 in the recipe; the panel shows 0 to 100 with 50 as neutral.
const toPanel = (v: number) => Math.round((v + 1) * 50);
const fromPanel = (v: number) => v / 50 - 1;

const freshSeed = () => Math.floor(Math.random() * 1e9);

function change(next: IlluminateSettings) {
  emit("change", next);
}
</script>
