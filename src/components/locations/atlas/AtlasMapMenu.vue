<template>
  <!-- The map's image menu (#1460, frames 02, 30 and 31): roll, replace or remove the picture, move or drop a
       window, and the battle-map flag. A desk's "Map" button opens it as a menu; the phone's "…" menu lists it as
       its "Map image" page, so it is drawn there without a popover of its own (`inline`). -->
  <DefineItems v-slot="{ close }">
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
    <p v-if="paintingStale" class="px-3 py-1.5 text-caption text-muted-foreground">The painting is older than the map's plan.</p>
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
  </DefineItems>

  <ReuseItems v-if="inline" :close="closeInline" />
  <MenuPopover v-else label="Map image">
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
    <template #default="{ close }"><ReuseItems :close="close" /></template>
  </MenuPopover>

  <!-- Outside the menu's panel on purpose: closing the menu unmounts the
       panel, and a file input that is gone fires no `change`. Inline, the panel is the phone's menu, which stays
       open until the file arrives. -->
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
import { createReusableTemplate } from "@vueuse/core";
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
import { useAllLocations } from "@/composables/locations/useLocations";
import { namesBeneath } from "@/lib/locations/tree";
import { paintingState } from "@/mapwright/public/painting";
import { offersGeneratedMap, parseMapRecipe } from "@/mapwright/public/placeRecipe";
import type { Location } from "@/types/location.types";

const [DefineItems, ReuseItems] = createReusableTemplate<{ close: (refocus: boolean) => void }>();

const { location, windowOn = null, inline = false } = defineProps<{
  location: Pick<
    Location,
    "id" | "name" | "map_scale" | "location_type" | "map_url" | "map_motion" | "is_battle_map" | "map_layer_url" | "source_map_id" | "plan_size" | "map_recipe"
  >;
  /** The ancestor whose map this place is a window on. */
  windowOn?: { name: string } | null;
  /** Draw the list itself, with no button or popover: the phone's "…" menu holds it as a page. */
  inline?: boolean;
}>();

const emit = defineEmits<{ moveWindow: []; done: [] }>();
/** An inline list closes by telling the menu that holds it. */
const closeInline = (): void => emit("done");

// ── A rolled map (#1456) ────────────────────────────────────────────────
const router = useRouter();
const generateLabel = computed(() => {
  if (!offersGeneratedMap(location)) return null;
  return parseMapRecipe(location.map_recipe) ? "Change the rolled map…" : "Roll a map…";
});

const painted = () => !!location.map_url && !!parseMapRecipe(location.map_recipe)?.painted;
const { data: places } = useAllLocations(painted);
const paintingStale = computed(() => painted() && paintingState(location, namesBeneath(places.value ?? [], location.id)) === "stale");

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
  // Inline, the list is still open when the picker comes back: a closed one would take the input with it.
  if (!inline) close(false);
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
  if (inline) closeInline();
}
</script>
