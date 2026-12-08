<template>
  <div
    v-if="isVoid"
    aria-hidden="true"
    class="w-full rounded-md border border-dashed border-border"
    :class="heightClass"
    data-pad-state="void"
  />

  <button
    v-else-if="cell.padId === null && cell.guest === null"
    type="button"
    class="flex w-full items-center justify-center gap-1.5 rounded-md border-[1.5px] border-dashed text-label text-muted-foreground transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    :class="[
      heightClass,
      dropOver ? 'border-primary bg-primary/10 text-foreground' : 'border-input bg-transparent',
      selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : '',
    ]"
    :aria-label="`Empty slot, lane ${cell.lane + 1} row ${cell.row + 1}. Add a sound or drop one here`"
    data-pad-state="empty"
    @click="emit('select')"
  >
    <IconAdd :class="size === 'md' ? 'h-4 w-4' : 'h-3 w-3'" aria-hidden="true" />
    <!-- A phone-sized slot is a quarter of a phone wide: the + alone says it, and the label stays for a screen reader. -->
    <span v-if="size !== 'md'">Add a sound</span>
  </button>

  <!-- The pad's own buttons (quill, next track, keep mix) are siblings of the pad, never inside it: a button cannot sit in a button. -->
  <div v-else class="relative w-full">
  <button
    ref="el"
    type="button"
    class="relative flex w-full cursor-pointer flex-col justify-between gap-1 overflow-hidden rounded-md text-start select-none transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [-webkit-touch-callout:none]"
    :class="[heightClass, borderClass, PADDING[size], lookClass, touchClass, dropOver ? 'outline-2 outline-primary' : '']"
    :draggable="editing && cell.guest === null"
    :data-guest="cell.guest !== null ? '' : undefined"
    :aria-label="padAccessibleName(cell, tool)"
    :data-pad-state="cell.light"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="cancelPress"
    @lostpointercapture="cancelPress"
    @keydown="onKeyDown"
    @keyup="onKeyUp"
    @blur="cancelPress"
    @contextmenu.prevent
    @dragstart="onDragStart"
  >
    <!-- The sound's art, coloured in the pad's hue: the picture gives its light and
         shade (luminosity blend) and the pad keeps its colour, so the hue still
         says what it is. Quieter at rest, so a lit pad still stands out. -->
    <span
      v-if="shownArt(cell.art) !== null"
      class="pointer-events-none absolute inset-0 isolate"
      :class="[ART_BG[hue], lit ? 'opacity-40' : 'opacity-25']"
      aria-hidden="true"
      data-pad-art
    >
      <img :src="shownArt(cell.art) ?? undefined" alt="" class="h-full w-full object-cover mix-blend-luminosity" loading="lazy" draggable="false" />
    </span>

    <!-- Volume tool: the level rises from the bottom, so the fill is the answer. -->
    <span
      v-if="tool === 'volume'"
      class="pointer-events-none absolute inset-x-0 bottom-0 border-t-2"
      :class="lit ? 'border-current bg-black/15' : levelClass"
      :style="{ height: `${Math.round(cell.volume * 100)}%` }"
      aria-hidden="true"
    />

    <span
      v-if="chip !== null"
      class="pointer-events-none absolute end-1.5 top-1.5 z-10 inline-flex items-center rounded-xs px-1.5 py-0.5 text-2xs font-bold tracking-wider uppercase"
      :class="chip.filled ? 'bg-foreground text-card' : 'border border-input bg-card text-foreground'"
      data-tool-chip
    >
      {{ chip.text }}
    </span>

    <!-- A scene or playlist says what it is above its name; the double border and the stacked edge say it at a distance. -->
    <span
      v-if="kindTag !== null && size !== 'sm'"
      class="relative -mb-0.5 text-2xs font-bold tracking-wider uppercase opacity-70"
      data-kind-tag
    >
      {{ kindTag }}
    </span>

    <!-- A guest's Keep, a playlist's next-track button and the mix dot sit in the corners (drawn outside the pad), so the name stops short of them. -->
    <span class="relative flex min-w-0 flex-col gap-0.5" :class="[cell.guest !== null ? 'pe-5 pointer-coarse:pe-9' : '', showNext ? 'pe-6 pointer-coarse:pe-9' : '', cell.mixDiffers ? 'ps-3' : '']">
      <!-- The name has the top line to itself; the kind icon sits at the start of the foot. -->
      <span
        class="min-w-0 font-semibold leading-tight [display:-webkit-box] [-webkit-box-orient:vertical] overflow-hidden"
        :class="NAME[size]"
      >
        {{ cell.name }}
      </span>
      <span v-if="subLine !== null" class="truncate text-label opacity-80" data-pad-sub>{{ subLine }}</span>
    </span>

    <span class="relative flex min-w-0 items-center gap-1.5 text-label" :class="blockedText ? 'text-destructive' : footClass">
      <!-- Colour says the category, but a playlist and a music track share one, and a scene and an
           ambience track another: the kind icon is what tells them apart. -->
      <KindGlyph
        v-if="size !== 'md'"
        :kind="kind"
        :count="cell.count"
        icon-class="h-3 w-3"
        :count-class="lit ? LIT_COUNT[hue] : 'text-card'"
        :class="[lit ? '' : PAD_ICON[hue], squeezable, cell.count !== null ? 'me-1' : '']"
        data-kind-glyph
      />
      <!-- How it plays, as glyph and word, always (the default too). On a squeezed small pad the key number outranks them: the light already says it loops. -->
      <component :is="modeIcon" class="h-3 w-3 shrink-0" :class="squeezable" aria-hidden="true" data-launch-glyph />
      <span class="shrink-0 whitespace-nowrap" :class="size === 'sm' ? 'hidden @min-[5rem]:inline' : ''" data-mode-word>{{ cell.modeWord }}</span>
      <IconRepeat v-if="cell.loop && size !== 'md'" class="h-3 w-3 shrink-0" :class="[lit ? '' : PAD_ICON[hue], squeezable]" aria-hidden="true" />
      <span v-if="lit" class="flex h-2.5 shrink-0 items-end gap-px" aria-hidden="true">
        <span
          v-for="bar in 4"
          :key="bar"
          class="h-full w-0.5 origin-bottom animate-eq rounded-full bg-current motion-reduce:animate-none motion-reduce:scale-y-60"
          :style="{ animationDelay: `${(bar - 1) * 0.17}s` }"
        />
      </span>
      <span class="truncate">{{ blockedText ? cell.blockedReason : cell.meta }}</span>
      <span class="flex-1" />
      <span v-if="cell.takes > 1" class="flex shrink-0 items-center gap-0.5" :title="`${cell.takes} takes`" aria-hidden="true">
        <span
          v-for="take in cell.takes"
          :key="take"
          class="h-1 w-1 rounded-full bg-current"
          :class="take - 1 === cell.nextTake ? 'opacity-100' : 'opacity-40'"
        />
      </span>
      <!-- A scene's layers: a solid bar is a bed that loops, a dashed tall one fires at random. -->
      <span v-if="cell.sceneLayers !== null" class="flex shrink-0 items-end gap-px" :class="squeezable" aria-hidden="true" data-scene-bars>
        <span
          v-for="(layer, index) in cell.sceneLayers"
          :key="index"
          class="w-1 rounded-xs"
          :class="layer === 'random' ? 'h-3 border border-dashed border-current' : 'h-2 bg-current'"
          :data-layer="layer"
        />
      </span>
      <!-- Every pad gives its top line to the name: the key sits in the bottom corner. -->
      <KeyCap v-if="showKey" class="shrink-0" :class="quillShown ? (holdToEdit ? 'me-5 pointer-coarse:me-0' : 'me-5 pointer-coarse:me-8') : ''">{{ cell.keyLabel }}</KeyCap>
    </span>

    <span
      v-if="lit && cell.progress > 0"
      class="pointer-events-none absolute inset-x-0 bottom-0 bg-black/15"
      :class="cell.kind === 'playlist' ? 'h-1' : 'h-0.5'"
      data-pad-progress
      aria-hidden="true"
    >
      <span class="block h-full origin-left bg-current opacity-75" :style="{ transform: `scaleX(${cell.progress})` }" />
    </span>
  </button>

  <!-- The hold ring: it grows from a quarter second so a long press is seen coming, and goes when the sheet opens or the finger moves. -->
  <span
    v-if="ringing"
    class="pointer-events-none absolute inset-0 rounded-md ring-2 ring-primary transition-[opacity,scale] duration-[350ms] ease-out starting:scale-95 starting:opacity-0 motion-reduce:transition-none"
    aria-hidden="true"
    data-hold-ring
  />

  <!-- Raw: a dot with a roomy tap area and no chrome of its own. Tapping it keeps the live mix on the pad. -->
  <button
    v-if="cell.mixDiffers && cell.padId !== null"
    type="button"
    class="absolute start-0 top-0 z-20 flex items-center justify-center p-1.5 pointer-coarse:p-3 focus-visible:outline-2 focus-visible:outline-ring"
    :aria-label="`Keep this mix on ${cell.name}`"
    data-mix-dot
    @click="emit('keepMix')"
  >
    <span class="block h-2 w-2 rounded-full bg-foreground ring-2 ring-card" />
  </button>

  <AppButton
    v-if="showNext"
    variant="ghost"
    size="icon-2xs"
    class="absolute end-1.5 top-1.5 z-20 pointer-coarse:size-9"
    :icon="IconSkipForward"
    aria-label="Next track"
    tooltip="Skip to the next track"
    data-next-track
    @click="emit('nextTrack')"
  />

  <!-- On a touch screen the page's hold opens the pad's sheet, so the quill would only cover the pad's words there. -->
  <AppButton
    v-if="quillShown"
    variant="ghost"
    size="icon-2xs"
    class="absolute end-1.5 bottom-1.5 z-20 pointer-coarse:size-9"
    :class="holdToEdit ? 'pointer-coarse:hidden' : ''"
    :icon="IconEdit"
    :aria-label="`Edit ${cell.name}`"
    :tooltip="`Edit ${cell.name}`"
    data-pad-quill
    @click="onEdit"
  />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { cn } from "@/lib/utils";
import {
  IconAdd,
  IconEdit,
  IconLaunchGate,
  IconLaunchRepeat,
  IconLaunchToggle,
  IconLaunchTrigger,
  IconRepeat,
  IconSkipForward,
} from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/soundboard/KeyCap.vue";
import { PAD_GLOW, PAD_ICON, PAD_LIT, PAD_REST, padHueOf, type PadHue } from "@/lib/audio/soundCategories";
import KindGlyph from "@/components/soundboard/KindGlyph.vue";
import type { DeckCellView, DeckTool } from "@/lib/audio/deck/deckSurface";
import { touchPlan, type TouchPlan } from "@/lib/audio/deck/touchPlan";
import type { LaunchMode } from "@/types/sound.types";
import { isLit, padAccessibleName, padKindOf, toolChipFor } from "./deckPadLook";

/**
 * One pad of the deck (#1136). It draws a `DeckCellView` and reports what the
 * hand did; it never plays anything, the deck controller does. The pad is a
 * bespoke control with its own chrome, which is why it is a raw button.
 * An empty slot while the deck is locked is a flat grey cell (keeps the grid a
 * grid); while editing it is a "+" button that selects it. No comment sits at
 * the top of the template: it would make the component a fragment.
 *
 * Every press is answered by exactly one release: pointerup, pointercancel and
 * the lostpointercapture the browser fires afterwards all land in `endPress`,
 * which only acts while a press is open. A Gate pad that never heard its
 * release would play forever.
 *
 * A finger is not pressed the moment it lands, because on a phone the same touch
 * may be the start of a scroll through the deck. What it means is `touchPlan`,
 * latched at pointerdown so a lock flipping mid-hold changes nothing: it is a
 * tap when it lifts where it landed, a hold once it has stayed still long
 * enough (to play a Gate, or to open the pad's sheet), and nothing at all once
 * it moves or the browser takes it for a scroll (pointercancel). A mouse, a pen
 * and a key still press at once, locked or not.
 */

const {
  cell,
  size,
  tool,
  editing = false,
  holdToEdit = false,
  selected = false,
  dropOver = false,
} = defineProps<{
  cell: DeckCellView;
  /** `sm` is the folded row, `md` the docked deck. */
  size: "sm" | "md" | "lg";
  tool: DeckTool;
  /** The deck is unlocked: the quill shows, an empty slot is a "+", pads can be dragged, a touch selects. */
  editing?: boolean;
  /** A long touch hold opens the pad's sheet (the soundboard page; the dock has none). */
  holdToEdit?: boolean;
  /** Editing: the pad the editor is open on. */
  selected?: boolean;
  /** Editing: a pad is being dragged over this slot. */
  dropOver?: boolean;
}>();

const { shownArt } = useHideAiArt();

const emit = defineEmits<{
  press: [payload: { velocity?: number }];
  release: [];
  padVolume: [value: number];
  select: [];
  /** The quill: open the quick editor, anchored to the pad. */
  edit: [anchor: HTMLElement];
  /** A long touch hold: open the pad's sheet. */
  hold: [];
  /** A playlist pad's next-track button. */
  nextTrack: [];
  /** The mix dot: write the live volume and effect to the pad. */
  keepMix: [];
}>();

const el = ref<HTMLButtonElement | null>(null);

const isVoid = computed(() => cell.padId === null && cell.guest === null && !editing);
// The colour: the category's, or a playlist's or scene's own hue.
const hue = computed<PadHue>(() => padHueOf(cell.kind, cell.category));
const lit = computed(() => isLit(cell));
const kind = computed(() => padKindOf(cell));
const chip = computed(() => (!editing && cell.guest === null ? toolChipFor(cell, tool) : null));
const blockedText = computed(() => cell.light === "blocked" && cell.blockedReason !== null);

const HEIGHT = { sm: "min-h-15", md: "min-h-21", lg: "min-h-30" } as const;
const heightClass = computed(() => HEIGHT[size]);
// `md` is a phone's deck and the dock: a pad a quarter of a phone wide gives its room to the name (PhoneDeck artboard).
const PADDING = { sm: "@container px-2 py-1.5", md: "p-1.5", lg: "px-2.5 py-2" } as const;
const NAME = { sm: "text-label-lg [-webkit-line-clamp:2]", md: "text-label-lg [-webkit-line-clamp:3] [overflow-wrap:anywhere] hyphens-auto", lg: "text-body [-webkit-line-clamp:2]" } as const;

/** Gone when a small pad is too narrow for them (the pad is its own container at sm). */
const squeezable = computed(() => (size === "sm" ? "hidden @min-[4rem]:block" : ""));

const showKey = computed(() => cell.keyLabel !== null && chip.value === null && cell.guest === null);

const quillShown = computed(() => editing && cell.padId !== null && cell.guest === null);
const showNext = computed(() => cell.kind === "playlist" && lit.value && cell.padId !== null);
const kindTag = computed(() => (cell.kind === "scene" ? "Scene" : cell.kind === "playlist" ? "Playlist" : null));

/** The line under the name: how many of a scene's layers fire at random, or the playlist's current track. */
const subLine = computed(() => {
  // A phone-sized scene has no room for the line; its layer bars still say it.
  if (cell.kind === "scene" && cell.sceneLayers !== null && size !== "md") {
    const random = cell.sceneLayers.filter((layer) => layer === "random").length;
    return `${random} of ${cell.sceneLayers.length} fire at random`;
  }
  if (cell.kind === "playlist") return cell.trackName;
  return null;
});

// A vertical drag must not scroll the page under the Volume tool.
const touchClass = computed(() => (tool === "volume" ? "touch-none" : "touch-manipulation"));

// Written out in full for Tailwind's scanner, like the maps in soundCategories.
const FADING: Record<PadHue, string> = {
  music: "bg-pad-music/30 border-pad-music",
  ambient: "bg-pad-ambient/30 border-pad-ambient",
  effects: "bg-pad-effects/30 border-pad-effects",
  playlist: "bg-pad-playlist/30 border-pad-playlist",
  scene: "bg-pad-scene/30 border-pad-scene",
};
const DUCKED: Record<PadHue, string> = {
  music: "bg-pad-music/24 border-pad-music/60",
  ambient: "bg-pad-ambient/24 border-pad-ambient/60",
  effects: "bg-pad-effects/24 border-pad-effects/60",
  playlist: "bg-pad-playlist/24 border-pad-playlist/60",
  scene: "bg-pad-scene/24 border-pad-scene/60",
};
const SOLO_RING: Record<PadHue, string> = {
  music: "ring-2 ring-pad-music ring-offset-2 ring-offset-background",
  ambient: "ring-2 ring-pad-ambient ring-offset-2 ring-offset-background",
  effects: "ring-2 ring-pad-effects ring-offset-2 ring-offset-background",
  playlist: "ring-2 ring-pad-playlist ring-offset-2 ring-offset-background",
  scene: "ring-2 ring-pad-scene ring-offset-2 ring-offset-background",
};
const LEVEL_FILL: Record<PadHue, string> = {
  music: "bg-pad-music/30 border-pad-music",
  ambient: "bg-pad-ambient/30 border-pad-ambient",
  effects: "bg-pad-effects/30 border-pad-effects",
  playlist: "bg-pad-playlist/30 border-pad-playlist",
  scene: "bg-pad-scene/30 border-pad-scene",
};
const ART_BG: Record<PadHue, string> = {
  music: "bg-pad-music",
  ambient: "bg-pad-ambient",
  effects: "bg-pad-effects",
  playlist: "bg-pad-playlist",
  scene: "bg-pad-scene",
};
// On a lit pad the count bubble is the pad's ink, so its number takes the pad's own colour.
const LIT_COUNT: Record<PadHue, string> = {
  music: "text-pad-music",
  ambient: "text-pad-ambient",
  effects: "text-pad-effects",
  playlist: "text-pad-playlist",
  scene: "text-pad-scene",
};
const levelClass = computed(() => LEVEL_FILL[hue.value]);

/** A scene wears a 4px double border: two rules with the pad's own ground between them. */
const borderClass = computed(() => (cell.kind === "scene" ? "border-4 border-double" : "border"));

// A playlist is a stack of cards: a second edge offset down and right, drawn as shadows (px stays for shadows).
const STACKED = "shadow-[3px_3px_0_0_var(--color-card),3px_3px_0_1px_var(--color-pad-playlist)]";

const lookClass = computed(() => {
  const cat = hue.value;
  const classes: string[] = [];
  // The glow is a shadow too, and a playlist's stacked edge needs that property to itself.
  const glow = cell.kind === "playlist" ? STACKED : PAD_GLOW[cat];
  switch (cell.light) {
    case "playing":
    case "looping":
    case "held":
      classes.push(PAD_LIT[cat], glow);
      // A lit scene's border is its own fill, which would hide a double rule: draw it in the pad's ink.
      if (cell.kind === "scene") classes.push("border-pad-scene-fg/60!");
      break;
    case "fading":
      classes.push(FADING[cat]);
      break;
    case "ducked":
      classes.push(DUCKED[cat]);
      break;
    default:
      classes.push(PAD_REST[cat]);
  }
  if (cell.kind === "playlist" && !lit.value) classes.push(STACKED);
  if (cell.light === "held") classes.push("inset-ring-3 inset-ring-foreground");
  if (cell.light === "blocked") classes.push("opacity-60");
  if (cell.soloed) classes.push(SOLO_RING[cat]);
  if (selected) classes.push("ring-2 ring-primary ring-offset-2 ring-offset-background");
  // A guest is passing through, so it wears the empty slot's dashed edge. In ink, not
  // the category colour: a lit guest's fill is that colour and would swallow it.
  if (cell.guest !== null) return cn(classes, "border-dashed border-current/45");
  return classes;
});

// The foot is quieter than the name; on a lit pad it takes the pad's dark ink.
const footClass = computed(() => (lit.value ? "opacity-85" : "text-muted-foreground"));

const MODE_ICONS = {
  trigger: IconLaunchTrigger,
  toggle: IconLaunchToggle,
  gate: IconLaunchGate,
  repeat: IconLaunchRepeat,
} as const satisfies Record<LaunchMode, unknown>;
const modeIcon = computed(() => MODE_ICONS[cell.mode]);

function onEdit(): void {
  if (el.value !== null) emit("edit", el.value);
}

// ── Press ────────────────────────────────────────────────────────────────

let pressing = false;
let keyHeld = false;

function startPress(): void {
  if (pressing) return;
  pressing = true;
  emit("press", {});
}

/** The one place a release leaves from, whichever event got us here. */
function endPress(): void {
  dragging = false;
  if (!pressing) return;
  pressing = false;
  keyHeld = false;
  emit("release");
}

function levelFromPointer(event: PointerEvent): void {
  const box = el.value?.getBoundingClientRect();
  if (box === undefined || box.height <= 0) return;
  const raw = 1 - (event.clientY - box.top) / box.height;
  const value = Math.round(Math.min(1, Math.max(0, raw)) * 100) / 100;
  if (value !== lastVolume) {
    lastVolume = value;
    emit("padVolume", value);
  }
}
let lastVolume = -1;
let dragging = false;

// ── A finger: a tap, a hold, or a scroll that only started on a pad ─────────

/** A finger that travels further than this is scrolling, not pressing. */
const TOUCH_SLOP_PX = 10;
/** The hold ring starts growing here, so a long press is seen coming. */
const RING_FROM_MS = 250;

interface Touch {
  x: number;
  y: number;
  plan: TouchPlan;
  timers: ReturnType<typeof setTimeout>[];
}

let touch: Touch | null = null;
const ringing = ref(false);

function forgetTouch(): void {
  ringing.value = false;
  if (touch === null) return;
  for (const timer of touch.timers) clearTimeout(timer);
  touch = null;
}

/** pointercancel (the browser took the touch for a scroll), a lost capture, a blur: no press, and an open one ends. */
function cancelPress(): void {
  forgetTouch();
  endPress();
}

function onPointerUp(): void {
  const lifted = touch;
  forgetTouch();
  // A hold that opened the sheet has already dropped the touch, so its lift (and the click the browser
  // makes of it, which nothing here listens for) neither plays nor selects.
  if (lifted !== null) {
    // Lifted before any threshold: the tap the plan names.
    if (lifted.plan.onLift === "select") emit("select");
    else startPress();
  }
  endPress();
}

onBeforeUnmount(forgetTouch);

function openSheet(): void {
  touch = null;
  ringing.value = false;
  if (typeof navigator.vibrate === "function") navigator.vibrate(10);
  emit("hold");
}

function startTouch(event: PointerEvent): void {
  forgetTouch();
  const plan = touchPlan({ editing, holdToEdit, mode: cell.mode });
  const timers: ReturnType<typeof setTimeout>[] = [];
  if (plan.fireAtMs !== null) {
    timers.push(
      setTimeout(() => {
        touch = null;
        startPress();
      }, plan.fireAtMs),
    );
  }
  if (plan.editAtMs !== null) {
    timers.push(setTimeout(() => (ringing.value = true), RING_FROM_MS), setTimeout(openSheet, plan.editAtMs));
  }
  touch = { x: event.clientX, y: event.clientY, plan, timers };
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  const target = event.currentTarget;
  if (target instanceof HTMLElement && typeof target.setPointerCapture === "function") {
    target.setPointerCapture(event.pointerId);
  }
  if (tool === "volume") {
    dragging = true;
    lastVolume = -1;
    levelFromPointer(event);
    return;
  }
  if (event.pointerType === "touch") {
    startTouch(event);
    return;
  }
  // A mouse or pen plays at once, even in an unlocked deck: the quill is what edits.
  startPress();
}

function onPointerMove(event: PointerEvent): void {
  if (dragging) levelFromPointer(event);
  if (touch !== null && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > TOUCH_SLOP_PX) forgetTouch();
}

function onKeyDown(event: KeyboardEvent): void {
  if (tool === "volume") {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const step = event.key === "ArrowUp" ? 0.05 : -0.05;
      emit("padVolume", Math.round(Math.min(1, Math.max(0, cell.volume + step)) * 100) / 100);
    }
    return;
  }
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  // Holding a key auto-repeats keydown; a Gate pad must see one press, not a stutter.
  if (event.repeat || keyHeld) return;
  keyHeld = true;
  startPress();
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (keyHeld) endPress();
}

function onDragStart(event: DragEvent): void {
  if (!editing || cell.padId === null || event.dataTransfer === null) {
    event.preventDefault();
    return;
  }
  event.dataTransfer.setData("application/x-grimoire-pad", cell.padId);
  event.dataTransfer.effectAllowed = "move";
}
</script>
