<template>
  <!--
    Four tiles, one per LaunchMode, each saying in a word and a line how a press behaves.
    A raw <button role="radio"> on purpose: no primitive draws a two-line tile (glyph, word, hint) that fills solid
    ink when checked, and this is the only place that tile exists (the maintainer's design, 8 Dec 2026).
  -->
  <div role="radiogroup" aria-label="How it plays" class="grid grid-cols-2 gap-2">
    <button
      v-for="(tile, index) in tiles"
      :key="tile.mode"
      :ref="(el) => setRef(el, index)"
      type="button"
      role="radio"
      :aria-checked="model === tile.mode"
      :tabindex="model === tile.mode ? 0 : -1"
      class="flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      :class="[
        large ? 'min-h-16' : 'min-h-14',
        model === tile.mode ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:bg-muted',
      ]"
      @click="model = tile.mode"
      @keydown="(e) => onKey(e, index)"
    >
      <span class="flex items-center gap-1.5 font-cinzel text-label-lg font-bold">
        <component :is="tile.icon" class="size-4 shrink-0" aria-hidden="true" />
        {{ tile.word }}
      </span>
      <span class="text-caption leading-snug" :class="model === tile.mode ? 'text-background/80' : 'text-muted-foreground'">
        {{ tile.hint }}
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, type ComponentPublicInstance } from "vue";
import { modeWordOf } from "@/lib/audio/deck/deckModel";
import { IconLaunchGate, IconLaunchRepeat, IconLaunchToggle, IconLaunchTrigger } from "@/lib/icons";
import type { LaunchMode } from "@/types/sound.types";

const model = defineModel<LaunchMode>({ required: true });
const { loop, large = false } = defineProps<{
  /** Whether the pad loops: a toggle tile reads "Loops" or "Plays through" by it. */
  loop: boolean;
  /** Taller tiles for a finger. */
  large?: boolean;
}>();

const ORDER: LaunchMode[] = ["toggle", "trigger", "gate", "repeat"];

const tiles = computed(() =>
  ORDER.map((mode) => ({
    mode,
    word: modeWordOf(mode, loop),
    icon: { toggle: IconLaunchToggle, trigger: IconLaunchTrigger, gate: IconLaunchGate, repeat: IconLaunchRepeat }[mode],
    hint: hintOf(mode, loop),
  })),
);

function hintOf(mode: LaunchMode, loops: boolean): string {
  switch (mode) {
    case "toggle":
      return loops ? "Plays until you tap it again" : "Plays its tracks, tap to stop";
    case "trigger":
      return "Plays through, then stops";
    case "gate":
      return "Sounds only while pressed";
    case "repeat":
      return "Fires again on a beat while held";
  }
}

const refs: (HTMLElement | null)[] = [];
function setRef(el: Element | ComponentPublicInstance | null, index: number) {
  refs[index] = el instanceof HTMLElement ? el : null;
}

// The radiogroup keyboard pattern: arrows move the choice and the focus together, wrapping at the ends.
function onKey(event: KeyboardEvent, index: number) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (step === 0) return;
  event.preventDefault();
  const next = (index + step + ORDER.length) % ORDER.length;
  const mode = ORDER[next];
  if (mode === undefined) return;
  model.value = mode;
  refs[next]?.focus();
}
</script>
