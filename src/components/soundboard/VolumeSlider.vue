<template>
  <div class="flex items-center gap-2 min-w-0">
    <span
      v-if="label && !labelHidden"
      class="text-label shrink-0"
      :class="muted ? 'text-muted-foreground/50' : 'text-muted-foreground'"
    >
      {{ label }}
    </span>
    <AppRange
      size="sm"
      :accent="accent === 'green' ? 'success' : 'primary'"
      :min="0"
      :max="1"
      :step="0.02"
      :class="['shrink-0', wide ? 'flex-1' : compact ? 'w-10' : 'w-16']"
      :model-value="modelValue"
      :aria-label="label ? `${label} volume` : 'Volume'"
      :disabled="!!disabledReason"
      :title="disabledReason || undefined"
      @update:model-value="onInput"
    />
    <span
      v-if="showPercent"
      class="text-2xs tabular-nums shrink-0 w-8 text-right"
      :class="disabledReason ? 'text-muted-foreground/40' : 'text-muted-foreground'"
    >
      {{ disabledReason ? "—" : Math.round(modelValue * 100) }}
    </span>
  </div>
</template>

<script setup lang="ts">
import AppRange from "@/components/common/controls/AppRange.vue";

// One slider for every level in the soundboard: master, the three buses,
// per-sound, and Spotify. These were four copies of the same markup before the
// bus graph added two more places that needed one.

// Two accents, and the shrink is the point (#754). The map this once held opened with
// `gold: "accent-gold-500"`, which read as the soundboard's house colour and was not one:
// `--color-gold-500` is a fixed literal while `--primary` is themed, so the faders quietly
// stopped following the theme. `primary` follows it, as every other control does. `blue` and
// `purple` went too: they existed for a per-category fader that was never built.
//
// `green` earns its place twice: Spotify's own branding, and the generator-vs-file
// distinction in `SceneMixer` / `PlaylistTrackRow`. It maps to AppRange's `success` accent.

const {
  modelValue,
  label = "",
  labelHidden = false,
  showPercent = false,
  wide = false,
  compact = false,
  muted = false,
  accent = "primary",
  disabledReason = null,
} = defineProps<{
  modelValue: number;
  /** Shown ahead of the track, and used as the accessible name. */
  label?: string;
  /** Keep the label as the accessible name only, where a row has no width for it. */
  labelHidden?: boolean;
  /** Show the 0–100 readout after the track. */
  showPercent?: boolean;
  /** Fill available width instead of the fixed width. */
  wide?: boolean;
  /** Narrower fixed width, for widget rows where the default is too greedy. Ignored when `wide`. */
  compact?: boolean;
  /** Dim the label — used when the level is inaudible because a parent is at zero. */
  muted?: boolean;
  /** `green` for Spotify's branding and for file layers sitting beside a generator's; otherwise the themed default. */
  accent?: "primary" | "green";
  /**
   * Why this level cannot be changed right now, or null when it can.
   *
   * Set for every fader that drives the audio engine, so direct output on iOS
   * shows a disabled control with an explanation instead of one that slides
   * and silently does nothing. Spotify's fader goes through its own Web API
   * and keeps working, so it never passes this.
   */
  disabledReason?: string | null;
}>();

const emit = defineEmits<{ "update:modelValue": [value: number] }>();

function onInput(value: number): void {
  emit("update:modelValue", value);
}
</script>
