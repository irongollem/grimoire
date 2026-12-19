<template>
  <!-- Four icon-only buttons, top right of a place's map (the maintainer's
       decision of 14 Nov 2026): Measure a route, Line up the grid, Place pins
       and the Map image menu. Every edit happens on the map itself. -->
  <div class="flex items-center gap-1.5">
    <AppButton
      variant="subtle"
      size="icon-xs"
      class="bg-background/85 backdrop-blur-sm"
      :icon="IconRuler"
      :active="tool === 'measure'"
      tooltip="Measure a route"
      @click="toggle('measure')"
    />
    <AppButton
      v-if="location.map_url"
      variant="subtle"
      size="icon-xs"
      class="bg-background/85 backdrop-blur-sm"
      :icon="IconHash"
      :active="tool === 'grid'"
      tooltip="Line up the grid"
      @click="toggle('grid')"
    />
    <AppButton
      variant="subtle"
      size="icon-xs"
      class="bg-background/85 backdrop-blur-sm"
      :icon="IconPin"
      :active="tool === 'pins'"
      tooltip="Place pins"
      @click="toggle('pins')"
    />

    <MenuPopover label="Map image">
      <template #trigger="{ toggle: toggleMenu, open }">
        <AppButton
          variant="subtle"
          size="icon-xs"
          class="bg-background/85 backdrop-blur-sm"
          :icon="IconFolder"
          :active="open"
          tooltip="Map image"
          aria-haspopup="menu"
          :aria-expanded="open"
          @click="toggleMenu"
        />
      </template>
      <template #default="{ close }">
        <template v-if="windowOn">
          <AppButton variant="menu" size="md" block class="rounded-none" :icon="IconDice" :label="`Roll it on ${windowOn.name}'s map…`" role="menuitem" @click="generate(close)" />
          <AppButton variant="menu" size="md" block class="rounded-none" :icon="IconDice" label="Give it a map of its own…" role="menuitem" @click="ownMap(close)" />
          <AppButton variant="menu" size="md" block class="rounded-none" :icon="IconMap" label="Move the window…" role="menuitem" @click="moveWindow(close)" />
          <AppButton variant="menu" size="md" block class="rounded-none" tone="danger" :icon="IconDelete" :label="`Stop showing ${windowOn.name}'s map`" role="menuitem" @click="dropWindow(close)" />
        </template>
        <AppButton
          v-else-if="generateLabel"
          variant="menu"
          size="md"
          block
          class="rounded-none"
          :icon="IconDice"
          :label="generateLabel"
          role="menuitem"
          @click="generate(close)"
        />
        <AppButton
          variant="menu"
          size="md"
          block
          class="rounded-none"
          :icon="IconUpload"
          :label="windowOn ? 'Upload a map of its own…' : 'Replace image…'"
          role="menuitem"
          :disabled="picture.busy.value"
          @click="chooseFile(close)"
        />
        <AppButton
          v-if="location.map_url"
          variant="menu"
          size="md"
          block
          class="rounded-none"
          tone="danger"
          :icon="IconDelete"
          label="Remove image"
          role="menuitem"
          :disabled="picture.busy.value"
          @click="removeImage(close)"
        />
        <p v-if="location.map_motion !== null" class="px-3 py-1.5 text-caption text-muted-foreground">
          A moving map: it plays on this device's screens. Players see the still.
        </p>
        <!-- The flag is a fact about the map as an image, so it stays reachable with no picture at all. -->
        <div class="px-3 py-1.5">
          <AppCheckbox
            :model-value="location.is_battle_map"
            size="sm"
            label="This is a battle map, not a region"
            hint="It keeps a battle map out of the Atlas's geography zoom."
            :disabled="picture.busy.value"
            @update:model-value="picture.setBattleMap"
          />
        </div>
      </template>
    </MenuPopover>

    <!-- Outside the menu's panel on purpose: closing the menu unmounts the
         panel, and a file input that is gone fires no `change`. -->
    <input
      ref="fileInput"
      type="file"
      :accept="PICTURE_ACCEPT"
      class="sr-only"
      aria-label="Choose a map file"
      @change="onFile"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { usePlacePicture } from "@/composables/locations/usePlacePicture";
import { useToast } from "@/composables/useToast";
import { IconDelete, IconDice, IconFolder, IconHash, IconMap, IconPin, IconRuler, IconUpload } from "@/lib/icons";
import type { MapTool } from "@/lib/locations/mapTool";
import { generateMapRoute } from "@/lib/locations/placeRoute";
import { PICTURE_ACCEPT } from "@/lib/mapImport/bringFile";
import { offersGeneratedMap, parseMapRecipe } from "@/mapwright/public/placeRecipe";
import type { Location } from "@/types/location.types";

const { location, windowOn = null } = defineProps<{
  location: Pick<
    Location,
    "id" | "location_type" | "map_url" | "map_motion" | "is_battle_map" | "map_layer_url" | "source_map_id" | "plan_size" | "map_recipe"
  >;
  /** The ancestor whose map this place is a window on. */
  windowOn?: { name: string } | null;
}>();

const emit = defineEmits<{ moveWindow: [] }>();

/** The tool that is on; clicking its own button turns it off. */
const tool = defineModel<MapTool | null>("tool", { required: true });

function toggle(next: MapTool): void {
  tool.value = tool.value === next ? null : next;
}

// ── A rolled map (#1456) ────────────────────────────────────────────────
const router = useRouter();
const generateLabel = computed(() => {
  if (!offersGeneratedMap(location)) return null;
  return parseMapRecipe(location.map_recipe) ? "Change the rolled map…" : "Roll a map…";
});

function generate(close: (refocus: boolean) => void): void {
  close(false);
  void router.push(generateMapRoute(location.id));
}

const { mutateAsync: updateLocation } = useUpdateLocation();
const toast = useToast();

function ownMap(close: (refocus: boolean) => void): void {
  close(false);
  void router.push({ path: generateMapRoute(location.id), query: { own: "1" } });
}

function moveWindow(close: (refocus: boolean) => void): void {
  close(false);
  emit("moveWindow");
}

async function dropWindow(close: (refocus: boolean) => void): Promise<void> {
  close(false);
  try {
    await updateLocation({ id: location.id, update: { map_recipe: null } });
  } catch (e) {
    toast.error(toast.fromError(e));
  }
}

// ── The picture's writes: the same ones the site workbench makes ────────────
const picture = usePlacePicture(() => location);
const fileInput = ref<HTMLInputElement | null>(null);

function chooseFile(close: (refocus: boolean) => void): void {
  close(false);
  fileInput.value?.click();
}

function removeImage(close: (refocus: boolean) => void): void {
  close(false);
  void picture.removePicture();
}

function onFile(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) void picture.setPicture(file);
}
</script>
