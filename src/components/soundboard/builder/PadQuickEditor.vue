<template>
  <div v-if="pad && kind" class="flex flex-col gap-3">
    <div v-if="!limited" class="space-y-1.5">
      <p class="text-caption font-bold tracking-widest text-muted-foreground uppercase">How it plays</p>
      <PadPlayTiles v-model="draft.mode" :loop="draft.loop" :large="layout === 'sheet'" />
    </div>

    <div class="space-y-1">
      <p class="text-label-lg text-muted-foreground">Volume</p>
      <VolumeSlider :model-value="draft.volume" wide show-percent label="Volume" label-hidden @update:model-value="setVolume" />
    </div>

    <div class="space-y-1">
      <p :id="soundsLikeId" class="text-label-lg text-muted-foreground">Sounds like</p>
      <div v-if="effectStyle === 'chips'" role="radiogroup" :aria-labelledby="soundsLikeId" class="flex flex-wrap gap-1.5">
        <AppButton
          v-for="option in SOUNDS_LIKE"
          :key="option.value"
          role="radio"
          :aria-checked="draft.effect === option.value"
          size="sm"
          variant="subtle"
          :active="draft.effect === option.value"
          :label="option.label"
          @click="setEffect(option.value)"
        />
      </div>
      <AppSelect v-else :model-value="draft.effect" aria-label="Sounds like" block @update:model-value="setEffect">
        <option v-for="option in SOUNDS_LIKE" :key="option.value" :value="option.value">{{ option.label }}</option>
      </AppSelect>
    </div>

    <template v-if="!limited">
      <div v-if="layout === 'sheet'" class="flex flex-col gap-1.5 border-t border-border pt-3">
        <AppButton variant="subtle" block class="justify-between" @click="emit('more')">
          <span><b>{{ firstRowTitle }}</b><template v-if="firstRowHint !== null"> · {{ firstRowHint }}</template></span>
        </AppButton>
        <AppButton variant="subtle" block class="justify-between" @click="emit('more')">
          <span><b>Fades and name</b></span>
        </AppButton>
      </div>
      <div v-else class="flex items-center justify-between gap-2 border-t border-border pt-3">
        <AppButton variant="ghost" size="sm" label="Takes, fades, name…" @click="emit('more')" />
        <AppButton variant="outline" tone="danger" size="sm" :icon="IconDelete" label="Remove" @click="remove" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useDeck } from "@/composables/soundboard/useDeck";
import { useDeckPads, useDeletePad, useUpdatePad } from "@/composables/soundboard/useDeckPads";
import { useSounds } from "@/composables/soundboard/useSounds";
import { usePlaylists } from "@/composables/soundboard/useSoundboardPlaylists";
import { useAutosave, type UseAutosaveHandle } from "@/composables/useAutosave";
import { useConfirm } from "@/composables/useConfirm";
import type { AudioEffectPreset } from "@/types/sound.types";
import { SOUNDS_LIKE } from "@/components/soundboard/soundsLike";
import { padCategory, padKind } from "@/lib/audio/deck/deckModel";
import { IconDelete } from "@/lib/icons";
import VolumeSlider from "../VolumeSlider.vue";
import PadPlayTiles from "./PadPlayTiles.vue";
import { draftFromPad, padPatch, type PadDraft } from "./padSettingsModel";

const {
  padId,
  layout = "popover",
  effectStyle = "select",
  limited = false,
} = defineProps<{
  padId: string;
  layout?: "popover" | "sheet";
  effectStyle?: "select" | "chips";
  /** The deck is locked: only Volume and Sounds like. */
  limited?: boolean;
}>();
const emit = defineEmits<{ more: []; removed: [] }>();

const { data: pads } = useDeckPads();
const { data: sounds } = useSounds();
const { data: playlists } = usePlaylists();
const { mutateAsync: updatePad } = useUpdatePad();
const { mutateAsync: deletePad } = useDeletePad();
const { confirm } = useConfirm();
const deck = useDeck();

const pad = computed(() => (pads.value ?? []).find((p) => p.id === padId) ?? null);
const playlistsById = computed(() => new Map((playlists.value ?? []).map((pl) => [pl.id, pl])));
const soundsById = computed(() => new Map((sounds.value ?? []).map((s) => [s.id, s])));
const kind = computed(() => (pad.value ? padKind(pad.value, playlistsById.value) : null));
const category = computed(() => {
  const first = pad.value?.takes[0];
  return kind.value ? padCategory(kind.value, first ? soundsById.value.get(first.sound_id)?.category ?? null : null) : "effects";
});
const playlist = computed(() => (pad.value?.playlist_id ? playlistsById.value.get(pad.value.playlist_id) ?? null : null));
const shownName = computed(() => {
  const own = pad.value?.name?.trim();
  if (own) return own;
  const first = pad.value?.takes[0];
  return (kind.value === "sound" && first ? soundsById.value.get(first.sound_id)?.name : playlist.value?.name) ?? "this pad";
});

const firstRowTitle = computed(() => (kind.value === "sound" ? "Takes" : kind.value === "scene" ? "Scene" : "Playlist"));
const firstRowHint = computed(() => {
  // A pad not loaded (or just removed) has no count to give, and saying "0" would be a lie.
  if (kind.value === "sound") return pad.value === null ? null : `${pad.value.takes.length}, played in turn`;
  return kind.value === "scene" ? "edit layers" : "edit tracks";
});

const draft = reactive<PadDraft>({
  name: "", loop: false, volume: 1, mode: "trigger", effect: "none", repeatMs: 500, fadeIn: "", fadeOut: "", vary: false, velocity: false,
});
let hydratedId: string | null = null;

// Only mode, volume and effect are edited here; the rest of the draft rides along untouched, so padPatch writes just those.
const autosave: UseAutosaveHandle<PadDraft> = useAutosave<PadDraft>({
  draft,
  initial: () => (pad.value && kind.value ? draftFromPad(pad.value, category.value, kind.value) : { ...draft }),
  equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  delay: 400,
  save: async (snapshot) => {
    const target = (pads.value ?? []).find((p) => p.id === hydratedId);
    if (!target) return;
    const targetKind = padKind(target, playlistsById.value);
    if (targetKind === null) return;
    const first = target.takes[0];
    const cat = padCategory(targetKind, first ? soundsById.value.get(first.sound_id)?.category ?? null : null);
    const patch = padPatch(snapshot, target, cat, targetKind);
    if (Object.keys(patch).length === 0) return;
    await updatePad({ id: target.id, patch });
  },
});

watch(
  () => (pad.value && kind.value ? pad.value.id : null),
  (id) => {
    if (id === null || id === hydratedId) return;
    hydratedId = id;
    autosave.reset();
  },
  { immediate: true },
);

const soundsLikeId = `${useId()}-sounds-like`;

// An edit made while the pad plays moves what is audible too. Done on the DM's own input, not by watching the draft:
// hydration also rewrites the draft, and must never overwrite a live mix with the saved values.
function setVolume(volume: number) {
  draft.volume = volume;
  deck.applyPadMix(padId, { volume });
}
function setEffect(effect: AudioEffectPreset) {
  draft.effect = effect;
  deck.applyPadMix(padId, { effect });
}

/** True while the Remove confirm is open, so clicking inside it does not dismiss the popover that asked. */
const confirming = ref(false);
defineExpose({ autosave, confirming });

async function remove() {
  confirming.value = true;
  const ok = await confirm(`Take ${shownName.value} off the deck?`, { title: "Take off the deck", confirmLabel: "Remove" }).finally(() => {
    confirming.value = false;
  });
  if (!ok) return;
  await autosave.hold();
  try {
    await deletePad(padId);
  } catch (error) {
    autosave.release();
    throw error;
  }
  emit("removed");
}
</script>
