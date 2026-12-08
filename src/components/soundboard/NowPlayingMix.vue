<template>
  <section :aria-label="compact ? undefined : 'Now playing'" class="space-y-2">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-label-lg font-semibold uppercase tracking-wide text-deck-locked">
        {{ compact ? `Now playing · ${mix.rows.value.length}` : "Now playing · the mix" }}
      </h3>
      <div class="flex items-center gap-1.5">
        <AppButton
          v-if="!compact"
          variant="outline"
          size="xs"
          :disabled="!mix.canSaveScene.value"
          tooltip="Keep the sounds playing now as a scene"
          @click="mix.saveAsScene()"
        >
          Save as scene
        </AppButton>
        <AppButton v-if="!compact" variant="outline" size="xs" :disabled="mix.isSilent.value" @click="mix.fadeAll()">
          Fade all
        </AppButton>
        <AppButton variant="live" size="xs" :disabled="mix.isSilent.value" @click="mix.stopAll()">
          Stop all
        </AppButton>
      </div>
    </header>

    <p v-if="mix.isSilent.value" class="text-caption italic text-muted-foreground">
      Silence. Tap a pad to set the scene.
    </p>

    <ul v-else class="space-y-1.5">
      <li v-for="row in mix.rows.value" :key="row.key" class="rounded-md border border-border bg-card">
        <div class="flex items-center gap-2 px-2 py-1.5">
          <span class="size-2.5 shrink-0 rounded-full" :class="HUE_SWATCH[row.hue]" aria-hidden="true" />
          <div class="min-w-0" :class="compact ? 'w-24 shrink-0' : 'w-40 shrink-0'">
            <p class="truncate text-label-lg font-semibold text-foreground">{{ row.name }}</p>
            <p class="truncate text-2xs text-muted-foreground">
              {{ compact ? effectWords(row.effect) : row.meta }}
            </p>
          </div>
          <VolumeSlider
            class="min-w-0 flex-1"
            wide
            :label="row.name"
            label-hidden
            :model-value="row.volume"
            @update:model-value="row.setVolume($event)"
          />
          <AppSelect
            v-if="!compact"
            size="sm"
            :model-value="row.effect"
            :disabled="!row.canSetEffect"
            :aria-label="`${row.name} sounds like`"
            @update:model-value="row.setEffect($event)"
          >
            <option v-for="option in SOUNDS_LIKE" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </AppSelect>
          <AppButton
            v-if="!compact && row.keep !== null"
            variant="outline"
            size="xs"
            tooltip="Keep this mix on the pad"
            @click="row.keep()"
          >
            Keep
          </AppButton>
          <!-- A filled square, through the slot: the outline glyph alone read as an empty checkbox beside the select. -->
          <AppButton variant="subtle" size="icon-sm" :aria-label="`Stop ${row.name}`" @click="row.stop()">
            <template #icon><IconStop class="size-3 fill-current" aria-hidden="true" /></template>
          </AppButton>
        </div>

        <ul v-if="!compact && row.layers.length > 0" class="space-y-1 border-t border-border/60 py-1.5 pe-2 ps-7">
          <li v-for="layer in row.layers" :key="layer.soundId" class="flex items-center gap-2">
            <div class="w-40 shrink-0 min-w-0">
              <p class="truncate text-label text-foreground">{{ layer.name }}</p>
              <p class="truncate text-2xs text-muted-foreground">{{ layer.meta }}</p>
            </div>
            <VolumeSlider
              class="min-w-0 flex-1"
              wide
              :label="layer.name"
              label-hidden
              :model-value="layer.level"
              @update:model-value="layer.setLevel($event)"
            />
            <AppButton v-if="layer.random" variant="outline" size="xs" @click="layer.fire()">
              Fire now
            </AppButton>
          </li>
        </ul>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useNowPlayingMix } from "@/composables/soundboard/useNowPlayingMix";
import { SOUNDS_LIKE, soundsLikeLabel } from "@/lib/audio/audioEffectPresets";
import { IconStop } from "@/lib/icons";
import type { PadHue } from "@/lib/audio/soundCategories";
import type { AudioEffectPreset } from "@/types/sound.types";
import VolumeSlider from "./VolumeSlider.vue";

/**
 * Now playing · the mix, under the deck (the approved one-deck design). Full on
 * the desktop; `compact` is the phone's and the dock popover's version: rows of
 * swatch, name with the effect's words, fader and stop, with no layer rows and
 * no selects. It works locked or not, so there is no lock guard in here.
 * All the logic is in `useNowPlayingMix`.
 */
const { compact = false } = defineProps<{ compact?: boolean }>();

const mix = useNowPlayingMix();

// Written out in full for Tailwind's scanner.
const HUE_SWATCH: Record<PadHue, string> = {
  music: "bg-pad-music",
  ambient: "bg-pad-ambient",
  effects: "bg-pad-effects",
  playlist: "bg-pad-playlist",
  scene: "bg-pad-scene",
};

function effectWords(preset: AudioEffectPreset): string {
  return soundsLikeLabel(preset);
}
</script>
