<template>
  <!-- A place with no map yet (#1125, frame 04): a dashed card that is also
       the drop target, because "bring a map" is most often a file already on
       the desk. A site's actions open the full-screen editor and come back; a
       place that is not one brings its picture and then edits on the Map tab
       itself. A battle map is kept out of the Atlas's maps, so its card offers
       its own full-screen editor, or the way back into the Atlas. -->
  <WindowFramer v-if="framing && windowHost" :location="location" :host="windowHost" @close="framing = false" />
  <section
    v-else
    ref="zone"
    class="flex flex-col items-center gap-4 rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors"
    :class="dragging ? 'border-primary bg-primary/5' : 'border-border bg-muted/30'"
    aria-label="No map yet"
    @dragenter.prevent="dragging = true"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <IconMap class="h-10 w-10 text-muted-foreground/50" aria-hidden="true" />
    <div class="flex flex-col gap-1">
      <h3 class="text-heading-sm font-bold text-foreground">{{ location.name }} has no map.</h3>
      <p v-if="location.is_battle_map" class="max-w-md text-body text-muted-foreground">
        Its picture is marked as a battle map, which the Atlas keeps out of its maps.
        Edit the battle map, or show it in the Atlas as a region.
      </p>
      <p v-else class="max-w-md text-body text-muted-foreground">
        {{
          isSite
            ? "Draw the floor plan, bring a scan, or start from an empty grid."
            : offered
              ? "Roll one, or bring a picture of it and pin what is on it."
              : "Bring a picture of it and pin what is on it."
        }}
      </p>
    </div>

    <div class="flex flex-wrap items-center justify-center gap-2">
      <AppButton
        v-if="location.is_battle_map"
        variant="primary"
        :icon="IconEdit"
        label="Edit battle map"
        :disabled="busy"
        @click="startThen('base')"
      />
      <AppButton
        v-if="location.is_battle_map"
        variant="outline"
        :icon="IconMap"
        label="Show it in the Atlas"
        :disabled="busy || picture.busy.value"
        @click="picture.setBattleMap(false)"
      />
      <AppButton v-if="isSite" variant="primary" :icon="IconEdit" label="Draw one" :disabled="busy" @click="onDraw" />
      <AppButton v-if="windowHost" variant="primary" :icon="IconMap" :label="`Show this part of ${windowHost.place.name}'s map`" :disabled="busy" @click="framing = true" />
      <AppButton v-if="offered" :variant="windowHost ? 'outline' : 'primary'" :icon="IconDice" label="Roll a map" :disabled="busy" @click="router.push(generateMapRoute(location.id))" />
      <AppButton :variant="isSite || location.is_battle_map || offered ? 'outline' : 'primary'" :icon="IconUpload" label="Bring a map" :disabled="busy" @click="fileInput?.click()" />
      <AppButton v-if="isSite" variant="outline" :icon="IconGrid" label="Blank grid" :disabled="busy" @click="onBlankGrid" />
    </div>

    <input
      ref="fileInput"
      type="file"
      :accept="BRING_ACCEPT"
      class="sr-only"
      aria-label="Choose a map file"
      @change="onFileChosen"
    />
    <p class="text-caption text-muted-foreground">
      Or drop a file here (a picture, a moving map or a Universal VTT file), or paste one with {{ pasteKey }}.
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { BRING_ACCEPT } from "@/lib/mapImport/bringFile";
import { useMapImportStore } from "@/stores/mapImport";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useOpenSiteDrawing } from "@/cartographer/public/composables/useOpenSiteDrawing";
import { usePlacePicture } from "@/composables/locations/usePlacePicture";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";
import { pasteKeyLabel, usePasteFiles } from "@/composables/usePasteFiles";
import { IconDice, IconEdit, IconGrid, IconMap, IconUpload } from "@/lib/icons";
import { generateMapRoute, mapEditorRoute, type MapEditorLayer } from "@/lib/locations/placeRoute";
import WindowFramer from "@/components/locations/atlas/WindowFramer.vue";
import { offersGeneratedMap } from "@/mapwright/public/placeRecipe";
import { useWindowHost } from "@/mapwright/public/usePlaceMap";
import type { Location } from "@/types/location.types";

/** A blank grid's starting size (#1125, frame 04): big enough to lay out a
 *  small dungeon, and the editor resizes it. */
const BLANK_GRID = { cols: 30, rows: 20 };

const { location, isSite } = defineProps<{
  location: Location;
  /** Site-tier places get the Drawing and Plan to start from; every other
   *  place brings a picture and pins what is on it, on the Map tab. */
  isSite: boolean;
}>();

const offered = computed(() => offersGeneratedMap(location));
/** The ancestor this place could be a window on: a district of a rolled town, or a region of a rolled land. */
const { host } = useWindowHost(() => (offered.value ? location : null));
const windowHost = computed(() => (location.is_battle_map ? null : host.value));
const framing = ref(false);

const router = useRouter();
const toast = useToast();
const mapImport = useMapImportStore();
const fileInput = ref<HTMLInputElement | null>(null);
const zone = ref<HTMLElement | null>(null);

const dragging = ref(false);
const busy = ref(false);
const pasteKey = pasteKeyLabel();
usePasteFiles(zone, ([file]) => bring(file), { enabled: () => !busy.value });

/** Runs one start action, then opens the editor on the layer it set up. */
async function startThen(layer: MapEditorLayer, setup?: () => Promise<void>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await setup?.();
    await router.push(mapEditorRoute(location.id, layer));
  } catch (e) {
    toast.error(toast.fromError(e));
  } finally {
    busy.value = false;
  }
}

const picture = usePlacePicture(() => location);
const { openDrawing } = useOpenSiteDrawing();
const { mutateAsync: updateLocation } = useUpdateLocation();

function onDraw(): Promise<void> {
  return startThen("drawing", () => openDrawing(location));
}

function onBlankGrid(): Promise<void> {
  return startThen("zoning", async () => {
    await updateLocation({ id: location.id, update: { plan_size: BLANK_GRID } });
  });
}

/** Hands the file to "Bring a map" with this place as where it lives: dropped on a place, it is that place's map. */
function bring(file: File): void {
  mapImport.hold(file, location.id);
  void router.push("/cartographer/bring");
}

function onFileChosen(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) bring(file);
}

function onDrop(ev: DragEvent): void {
  dragging.value = false;
  const file = ev.dataTransfer?.files[0];
  if (file) bring(file);
}
</script>
