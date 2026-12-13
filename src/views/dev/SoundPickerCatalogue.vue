<template>
  <div class="flex max-w-sm flex-col gap-3">
    <ThemeField
      v-model="theme"
      slot="ambient"
      title="Ambience"
      blank-title="Same as the parent place"
      blank-detail="Takes the ambience of the place above"
    />
    <AppButton class="self-start" variant="outline" size="sm" label="Open SoundPickerDialog" @click="open = true" />
    <SoundPickerDialog
      :open="open"
      title="Choose a sound"
      hint="Static rows. The Spotify one says why it cannot be heard."
      :rows="rows"
      :current-key="picked"
      search-placeholder="Search the sounds"
      @pick="picked = $event"
      @close="open = false"
    />
  </div>
</template>

<script setup lang="ts">
/** /dev/components: the sound field and the picker dialog behind it. */
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SoundPickerDialog from "@/components/soundboard/picker/SoundPickerDialog.vue";
import ThemeField from "@/components/soundboard/picker/ThemeField.vue";
import { SOUND_KIND_ICON } from "@/lib/audio/soundKinds";
import type { SoundPickerRow } from "@/lib/audio/soundPickerRows";
import type { Sound } from "@/types/sound.types";

const theme = ref<string | null>(null);
const open = ref(false);
const picked = ref<string | null>("tavern");

const rows: SoundPickerRow[] = [
  { key: "tavern", title: "Tavern", detail: "Scene: Rainy Tavern", icon: SOUND_KIND_ICON.scene, sources: [] },
  {
    key: "forest",
    title: "Forest",
    detail: "1 loose sound: Birdsong",
    icon: SOUND_KIND_ICON.ambience,
    sources: [{ kind: "sound", sound: { id: "demo", name: "Birdsong", source_type: "spotify" } as Sound }],
  },
];
</script>
