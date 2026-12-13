<template>
  <div class="min-w-0">
    <AppButton
      variant="subtle"
      size="md"
      surface="muted"
      block
      class="min-w-0 justify-between text-left"
      :icon-right="IconChevronDown"
      :aria-label="`${title}: ${shownLabel}`"
      aria-haspopup="dialog"
      data-testid="theme-field"
      @click="openPicker"
    >
      <span class="flex min-w-0 flex-1 items-center gap-2">
        <IconMute v-if="silent" class="h-4 w-4 shrink-0" aria-hidden="true" />
        <span class="flex min-w-0 flex-col">
          <span class="truncate text-body" :class="modelValue === null ? 'text-muted-foreground' : 'text-foreground'">
            {{ shownLabel }}
          </span>
          <span v-if="caption !== null" class="truncate text-caption-sm font-normal text-muted-foreground">
            {{ caption }}
          </span>
        </span>
      </span>
    </AppButton>
    <ThemePickerDialog
      :open="open"
      :model-value="modelValue"
      :slot="slot"
      :blank-title="blankTitle"
      :blank-detail="blankDetail"
      :title="title"
      @update:model-value="emit('update:modelValue', $event)"
      @close="open = false"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * A theme label field: shows what is set and what answers it, and opens the
 * picker where each label can be listened to. A label nothing is tagged with yet
 * can still be typed there, so a place can be labelled before its scene exists.
 */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ThemePickerDialog from "@/components/soundboard/picker/ThemePickerDialog.vue";
import { usePlaylists } from "@/composables/soundboard/useSoundboardPlaylists";
import { useSounds } from "@/composables/soundboard/useSounds";
import { IconChevronDown, IconMute } from "@/lib/icons";
import { isSilenceTheme, themeOptions, type AudioSlot } from "@/lib/audio/audioThemes";
import { themeSummary } from "@/lib/audio/soundPickerRows";

const { modelValue, slot, placeholder, blankTitle, blankDetail, title } = defineProps<{
  modelValue: string | null;
  slot: AudioSlot;
  placeholder?: string;
  blankTitle: string;
  blankDetail: string;
  title: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string | null]; open: [] }>();

const playlists = usePlaylists();
const sounds = useSounds();
const open = ref(false);

const silent = computed(() => isSilenceTheme(modelValue));
const shownLabel = computed(() => {
  if (silent.value) return "Silence";
  if (modelValue !== null) return modelValue;
  return placeholder === undefined ? blankDetail : placeholder;
});
/** Null until both lists are read, so a label is never called unused too early. */
const caption = computed(() => {
  const lists = playlists.data.value;
  const loose = sounds.data.value;
  if (modelValue === null || silent.value || lists === undefined || loose === undefined) return null;
  return themeSummary(modelValue, themeOptions(slot, lists, loose));
});

function openPicker(): void {
  open.value = true;
  emit("open");
}
</script>
