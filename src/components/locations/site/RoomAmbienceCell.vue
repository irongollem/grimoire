<template>
  <div ref="root" class="flex min-w-0 flex-1 items-center gap-1.5">
    <component
      :is="silent ? IconMute : IconWind"
      class="h-3 w-3 shrink-0 text-muted-foreground/50"
    />
    <span class="shrink-0 truncate text-caption-sm text-muted-foreground">{{ prefix }}</span>
    <span
      v-if="chipValue"
      class="truncate rounded px-1.5 py-0.5 text-caption-sm"
      :class="chipClass"
    >{{ chipValue }}</span>
    <AppButton
      v-if="resolved.kind !== 'own' && resolved.kind !== 'silence'"
      variant="ghost"
      size="inline-xs"
      label="Set…"
      class="shrink-0"
      @click="openPicker"
    />
    <AppButton
      v-else
      variant="ghost"
      size="icon-xs"
      :icon="IconEdit"
      tooltip="Edit ambience"
      class="shrink-0"
      @click="openPicker"
    />
    <ThemePickerDialog
      v-if="pickerMounted"
      :open="picking"
      :model-value="ownTheme"
      slot="ambient"
      title="Ambient"
      blank-title="Use the place above"
      :blank-detail="blankDetail"
      @update:model-value="pick"
      @close="closePicker"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * One row's worth of the Ambience column (#868, story S7, frame "14 Room
 * audio"): what a location's ambient theme resolves to, plus the inline
 * control that edits *its own* `audio_theme` column — never the resolved
 * value, which for "Inherits" and inherited "silence" belongs to an ancestor
 * several rooms up, and editing it here would silently detach the room from
 * that ancestor rather than override it as the DM intended.
 *
 * Split out of `SiteRoomsPanel` (rather than inlined per row) because the
 * same cell renders both the site-default row and every room row beneath it
 * — one component with a `locationId` prop beats two copies of this branching.
 */
import { computed, nextTick, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ThemePickerDialog from "@/components/soundboard/picker/ThemePickerDialog.vue";
import { IconEdit, IconMute, IconWind } from "@/lib/icons";
import type { ResolvedAmbience } from "@/lib/locations/ambience";

const props = defineProps<{
  locationId: string;
  /** This location's own raw `audio_theme` column value — null means "inheriting". */
  ownTheme: string | null;
  resolved: ResolvedAmbience;
  /** What leaving `ownTheme` blank would give, for the picker's blank choice. */
  blankDetail: string;
}>();

const emit = defineEmits<{ save: [locationId: string, theme: string | null] }>();

// The dialog is mounted on first use, so an idle row costs nothing, and opened a
// tick later: a modal mounted already open never takes focus or animates in.
const pickerMounted = ref(false);
const picking = ref(false);

async function openPicker(): Promise<void> {
  pickerMounted.value = true;
  await nextTick();
  picking.value = true;
}

// "Set…" turns into the pencil once the pick lands, so the button that had focus is
// gone and the modal's hand-back would drop it to the page. Focus goes to whichever
// action button the row shows, now and again when the saved value changes it.
const root = ref<HTMLElement | null>(null);
let refocus = false;
function focusAction(): void {
  root.value?.querySelector<HTMLElement>("button")?.focus();
}
function closePicker(): void {
  picking.value = false;
  refocus = true;
  void nextTick(focusAction);
}
watch(
  () => props.resolved.kind,
  () => {
    if (!refocus) return;
    refocus = false;
    void nextTick(focusAction);
  },
);

function pick(theme: string | null): void {
  if (theme === props.ownTheme) return;
  emit("save", props.locationId, theme);
}

const silent = computed(() => props.resolved.kind === "silence" || props.resolved.kind === "silence-inherited");

// If/else rather than a switch: oxlint's `vue/return-in-computed-property`
// flags an exhaustive switch as a missing return even when every case does,
// the same false positive `lib/locations/tree.ts` documents on its own loop.
//
// "own" and "silence" are this location's own answer; every other kind
// (including "silence-inherited") reads from further up, hence "Inherits ·".
const prefix = computed(() => {
  if (props.resolved.kind === "own") return "Own theme →";
  if (props.resolved.kind === "silence") return "Deliberately silent →";
  if (props.resolved.kind === "inherited" || props.resolved.kind === "silence-inherited") return "Inherits ·";
  return "No ambience";
});

const chipValue = computed(() => (silent.value ? "silence" : props.resolved.theme));

const chipClass = computed(() => {
  if (silent.value) return "border border-dashed border-border text-muted-foreground italic";
  if (props.resolved.kind === "own") return "bg-primary/10 text-primary font-medium";
  return "bg-muted text-muted-foreground";
});
</script>
