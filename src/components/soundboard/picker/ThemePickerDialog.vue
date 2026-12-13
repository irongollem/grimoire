<template>
  <SoundPickerDialog
    :open="open"
    :title="title"
    :hint="hint"
    :rows="rows"
    :current-key="currentKey"
    search-placeholder="Search or type a new label"
    :loading="loading"
    @update:search="search = $event"
    @pick="pickKey"
    @close="emit('close')"
  >
    <template #pinned>
      <SoundPickerRowItem
        data-testid="theme-blank"
        :title="blankTitle"
        :detail="blankDetail"
        :current="modelValue === null"
        @pick="pick(null)"
      />
      <SoundPickerRowItem
        v-if="slot === 'ambient'"
        data-testid="theme-silence"
        title="Silence"
        detail="Keep this place quiet on purpose"
        :icon="IconMute"
        :current="silent"
        @pick="pick(SILENCE_THEME)"
      />
      <li v-if="failed" class="py-3 text-caption text-destructive">
        Couldn't load the soundboard. Close this and try again.
      </li>
      <SoundPickerRowItem
        v-if="unmatched !== null"
        data-testid="theme-unmatched"
        :title="unmatched"
        detail="Nothing is tagged with this yet, so nothing plays"
        current
      />
      <SoundPickerRowItem
        v-if="newLabel !== null"
        data-testid="theme-new"
        :title="`Use &quot;${newLabel}&quot; as a new label`"
        :detail="newLabelDetail"
        :icon="IconAdd"
        @pick="pick(newLabel)"
      />
    </template>
  </SoundPickerDialog>
</template>

<script setup lang="ts">
/** Choosing the theme label a place, an encounter or a beat asks the soundboard for. */
import { computed, ref } from "vue";
import SoundPickerDialog from "@/components/soundboard/picker/SoundPickerDialog.vue";
import SoundPickerRowItem from "@/components/soundboard/picker/SoundPickerRowItem.vue";
import { usePlaylists } from "@/composables/soundboard/useSoundboardPlaylists";
import { useSounds } from "@/composables/soundboard/useSounds";
import { IconAdd, IconMute } from "@/lib/icons";
import {
  isSilenceTheme,
  normaliseTheme,
  SILENCE_THEME,
  themeOptions,
  type AudioSlot,
} from "@/lib/audio/audioThemes";
import { themeRows } from "@/lib/audio/soundPickerRows";

const { open, modelValue, slot, blankTitle, blankDetail, title } = defineProps<{
  open: boolean;
  modelValue: string | null;
  slot: AudioSlot;
  /** The "no label" choice, in the words of the surface asking. */
  blankTitle: string;
  blankDetail: string;
  title: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string | null]; close: [] }>();

const playlists = usePlaylists(() => open);
const sounds = useSounds(() => open);
const loading = computed(() => playlists.isLoading.value || sounds.isLoading.value);
const failed = computed(() => playlists.isError.value || sounds.isError.value);
/** Only then can a label be called unused. */
const known = computed(() => !loading.value && !failed.value);

const options = computed(() =>
  themeOptions(
    slot,
    playlists.data.value === undefined ? [] : playlists.data.value,
    sounds.data.value === undefined ? [] : sounds.data.value,
  ),
);
const rows = computed(() => themeRows(options.value));

const search = ref("");
const silent = computed(() => isSilenceTheme(modelValue));
const hasOption = (label: string): boolean => options.value.some((o) => o.key === normaliseTheme(label));
const currentKey = computed(() =>
  modelValue !== null && hasOption(modelValue) ? normaliseTheme(modelValue) : null,
);
/** A saved label nothing answers, shown so the DM sees what is set. */
const unmatched = computed(() =>
  known.value && modelValue !== null && !silent.value && !hasOption(modelValue) ? modelValue : null,
);
const newLabel = computed(() => {
  const typed = search.value.trim().replace(/\s+/g, " ");
  if (!known.value || typed === "" || isSilenceTheme(typed) || hasOption(typed)) return null;
  return typed;
});

const hint = computed(() =>
  slot === "ambient"
    ? "Labels on your ambient scenes and sounds. Listening plays on this device only."
    : "Labels on your music playlists and sounds. Listening plays on this device only.",
);
const newLabelDetail = computed(() => {
  const kind = slot === "ambient" ? "ambient scene" : "music playlist";
  return `Not on any ${kind} yet. Tag one with it on the soundboard and it plays here.`;
});

function pick(value: string | null): void {
  emit("update:modelValue", value);
  emit("close");
}
function pickKey(key: string): void {
  const option = options.value.find((o) => o.key === key);
  if (option !== undefined) pick(option.label);
}
</script>
