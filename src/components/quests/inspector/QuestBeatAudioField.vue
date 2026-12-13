<template>
  <div class="min-w-0">
    <AppButton
      variant="subtle"
      size="md"
      surface="muted"
      block
      class="min-w-0 justify-between text-left"
      :icon-right="IconChevronDown"
      :aria-label="`${copy.title}: ${chosen === undefined ? copy.find : chosen.title}`"
      aria-haspopup="dialog"
      data-testid="beat-audio-field"
      @click="open = true"
    >
      <span class="min-w-0 flex-1 truncate text-body" :class="chosen === undefined ? 'text-muted-foreground' : 'text-foreground'">
        {{ chosen === undefined ? copy.find : chosen.title }}
      </span>
    </AppButton>
    <SoundPickerDialog
      :open="open"
      :title="copy.title"
      :hint="copy.hint"
      :rows="rows"
      :current-key="chosen === undefined ? null : chosen.key"
      :search-placeholder="copy.search"
      :loading="playlists.isLoading.value || sounds.isLoading.value"
      @pick="pick"
      @close="open = false"
    >
      <template #pinned>
        <li v-if="playlists.isError.value || sounds.isError.value" class="py-3 text-caption text-destructive">
          Couldn't load the soundboard. Close this and try again.
        </li>
      </template>
    </SoundPickerDialog>
  </div>
</template>

<script setup lang="ts">
/** The field that places one sound, scene or playlist on a beat, chosen by ear. */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SoundPickerDialog from "@/components/soundboard/picker/SoundPickerDialog.vue";
import { usePlaylists } from "@/composables/soundboard/useSoundboardPlaylists";
import { useSounds } from "@/composables/soundboard/useSounds";
import { concreteRows, type ConcreteSoundType } from "@/lib/audio/soundPickerRows";
import { IconChevronDown } from "@/lib/icons";

const COPY: Record<ConcreteSoundType, { title: string; find: string; hint: string; search: string }> = {
  sound: { title: "Choose a sound", find: "Find sound…", hint: "Your sounds. Listening plays on this device only.", search: "Search sounds" },
  audio_scene: { title: "Choose a scene", find: "Find scene…", hint: "Your ambient scenes. Listening plays on this device only.", search: "Search scenes" },
  playlist: { title: "Choose a playlist", find: "Find playlist…", hint: "Your music playlists. Listening plays on this device only.", search: "Search playlists" },
};

const { type, modelValue } = defineProps<{ type: ConcreteSoundType; modelValue: string }>();
const emit = defineEmits<{ "update:modelValue": [id: string] }>();

const playlists = usePlaylists();
const sounds = useSounds();
const open = ref(false);

const copy = computed(() => COPY[type]);
const rows = computed(() => concreteRows(type, playlists.data.value ?? [], sounds.data.value ?? []));
const chosen = computed(() => rows.value.find((row) => row.key === modelValue));

function pick(id: string): void {
  emit("update:modelValue", id);
  open.value = false;
}
</script>
