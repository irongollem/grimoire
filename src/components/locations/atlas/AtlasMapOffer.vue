<template>
  <!--
    Above the map bar, on a map that is not this place's own (#1460). Frame 07: "has no map of its own", the pin lit.
    Frame 08: "is not on X's map yet. Click where it stands." Frames 09 and 10: the stand-in's quiet line.
  -->
  <section data-slip class="flex max-w-155 flex-col gap-2 bg-card px-4 py-3" aria-label="No map of its own">
    <div class="flex items-start gap-3">
      <p v-if="form === 'standin'" class="text-body text-foreground italic">A stand-in until you add your own map</p>
      <p v-else class="text-body text-foreground">
        <template v-if="form === 'unpinned'"><strong>{{ name }} is not on {{ hostName }}'s map yet.</strong> Click where it stands.</template>
        <template v-else><strong>{{ name }} has no map of its own.</strong> This is {{ hostName }}'s.</template>
      </p>
      <AppButton v-if="form !== 'standin'" variant="ghost" size="icon-xs" class="ml-auto shrink-0" :icon="IconClose" tooltip="Close" @click="emit('close')" />
    </div>
    <p v-if="isBattleMap" class="text-caption text-muted-foreground">
      Its picture is marked as a battle map, which the Atlas keeps out of its maps. Edit the battle map, or show it in the
      Atlas as a region.
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <AppButton v-if="form === 'unpinned'" variant="subtle" size="sm" label="Skip" @click="emit('skip')" />
      <template v-if="isBattleMap">
        <AppButton :variant="primaryIf('battle')" size="sm" :icon="IconEdit" label="Edit battle map" :disabled="busy" @click="emit('editBattleMap')" />
        <AppButton variant="outline" size="sm" :icon="IconMap" label="Show it in the Atlas" :disabled="busy" @click="emit('showInAtlas')" />
      </template>
      <AppButton v-if="isSite" :variant="primaryIf('draw')" size="sm" :icon="IconEdit" :label="drawLabel" :disabled="busy" @click="emit('draw')" />
      <AppButton v-if="windowHostName" :variant="primaryIf('window')" size="sm" :icon="IconMap" :label="`Show this part of ${windowHostName}'s map`" :disabled="busy" @click="emit('showWindow')" />
      <span v-if="offersRoll" class="flex items-center gap-1.5">
        <AppButton :variant="primaryIf('roll')" size="sm" :icon="IconDice" label="Roll a map" :disabled="busy" @click="emit('roll')" />
        <AtlasBetaPill />
      </span>
      <AppButton :variant="primaryIf('bring')" size="sm" :icon="IconUpload" :label="form === 'standin' ? 'Upload' : 'Bring a map'" :disabled="busy" @click="fileInput?.click()" />
      <AppButton v-if="isSite" variant="outline" size="sm" :icon="IconGrid" label="Blank grid" :disabled="busy" @click="emit('blankGrid')" />
      <AppButton v-if="canMove" variant="outline" size="sm" :icon="IconLocation" label="Move the pin" :active="moving" @click="emit('movePin')" />
    </div>

    <!-- No file to drop or key to paste on a touch screen. -->
    <p class="hidden text-caption text-muted-foreground lg:block">
      Or drop a file on the map (a picture, a moving map or a Universal VTT file), or paste one with {{ pasteKey }}.
    </p>
    <input ref="fileInput" type="file" :accept="BRING_ACCEPT" class="sr-only" aria-label="Choose a map file" @change="onFile" />
  </section>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AtlasBetaPill from "@/components/locations/atlas/AtlasBetaPill.vue";
import { pasteKeyLabel } from "@/composables/usePasteFiles";
import { IconClose, IconDice, IconEdit, IconGrid, IconLocation, IconMap, IconUpload } from "@/lib/icons";
import { BRING_ACCEPT } from "@/lib/mapImport/bringFile";

const {
  form,
  name,
  hostName = null,
  isSite = false,
  isBattleMap = false,
  offersRoll = false,
  windowHostName = null,
  canMove = false,
  moving = false,
  busy = false,
} = defineProps<{
  /** Pinned on the borrowed map, not yet on it, or no map anywhere. */
  form: "pinned" | "unpinned" | "standin";
  name: string;
  hostName?: string | null;
  /** Only a site has a drawing and a plan to start from. */
  isSite?: boolean;
  isBattleMap?: boolean;
  offersRoll?: boolean;
  /** An ancestor whose map this place could show part of. */
  windowHostName?: string | null;
  canMove?: boolean;
  moving?: boolean;
  busy?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  skip: [];
  draw: [];
  blankGrid: [];
  roll: [];
  showWindow: [];
  movePin: [];
  editBattleMap: [];
  showInAtlas: [];
  file: [file: File];
}>();

const pasteKey = pasteKeyLabel();
const fileInput = useTemplateRef<HTMLInputElement>("fileInput");
function onFile(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) emit("file", file);
}

const drawLabel = computed(() => ({ pinned: "Draw one", unpinned: "Draw its own map", standin: "Draw" })[form]);

/** One gold button, the first way there is. Frame 08 draws none: the gold there is the click on the map. */
const primary = computed(() => {
  if (form === "unpinned") return null;
  if (isBattleMap) return "battle";
  if (isSite) return "draw";
  if (windowHostName) return "window";
  return offersRoll ? "roll" : "bring";
});
const primaryIf = (action: string) => (primary.value === action ? "primary" : "outline");
</script>
