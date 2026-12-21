<template>
  <!-- The map bar's "Map" menu (#1460, frames 02 and 31): roll, replace or remove the picture, move or drop a
       window, and the battle-map flag. -->
  <MenuPopover label="Map image">
    <template #trigger="{ toggle: toggleMenu, open }">
      <AppButton
        variant="subtle"
        size="sm"
        :icon="IconMap"
        label="Map"
        :active="open"
        tooltip="Map image"
        aria-haspopup="menu"
        :aria-expanded="open"
        @click="toggleMenu"
      />
    </template>
    <template #default="{ close }">
      <!-- Every way into the roller carries its Beta pill beside it. -->
      <template v-if="windowOn">
        <div class="flex items-center pr-3">
          <AppButton variant="menu" size="md" class="flex-1 rounded-none" :icon="IconDice" :label="`Roll it on ${windowOn.name}'s map…`" role="menuitem" @click="generate(close)" />
          <AtlasBetaPill />
        </div>
        <div class="flex items-center pr-3">
          <AppButton variant="menu" size="md" class="flex-1 rounded-none" :icon="IconDice" label="Give it a map of its own…" role="menuitem" @click="ownMap(close)" />
          <AtlasBetaPill />
        </div>
        <AppButton variant="menu" size="md" block class="rounded-none" :icon="IconMap" label="Move the window…" role="menuitem" @click="moveWindow(close)" />
        <AppButton variant="menu" size="md" block class="rounded-none" tone="danger" :icon="IconDelete" :label="`Stop showing ${windowOn.name}'s map`" role="menuitem" @click="dropWindow(close)" />
      </template>
      <div v-else-if="generateLabel" class="flex items-center pr-3">
        <AppButton variant="menu" size="md" class="flex-1 rounded-none" :icon="IconDice" :label="generateLabel" role="menuitem" @click="generate(close)" />
        <AtlasBetaPill />
      </div>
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
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import AtlasBetaPill from "@/components/locations/atlas/AtlasBetaPill.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { usePlacePicture } from "@/composables/locations/usePlacePicture";
import { useToast } from "@/composables/useToast";
import { IconDelete, IconDice, IconMap, IconUpload } from "@/lib/icons";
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
