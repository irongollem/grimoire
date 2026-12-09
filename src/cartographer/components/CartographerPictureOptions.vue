<template>
  <CartographerOptionsSlip :title="liningUp ? 'Line up the grid' : 'Base image'">
    <template v-if="liningUp && natural && draft">
      <PictureGridFields v-model="draft" v-model:box-mode="boxMode" :natural="natural" class="basis-full" />
      <div class="flex basis-full items-center gap-1.5">
        <AppButton variant="primary" size="sm" label="Done" @click="emit('done')" />
        <AppButton variant="ghost" fill="muted" size="sm" label="Cancel" @click="emit('cancel')" />
      </div>
    </template>
    <template v-else>
      <p v-if="hasPicture && !calibrated" class="basis-full text-caption text-ink-caution">
        Line up the grid to trace and draw over it.
      </p>
      <p v-else-if="!hasPicture" class="basis-full text-caption text-muted-foreground">
        A scan, a screenshot or a render. Add one and it sits under the drawing and the zones.
      </p>
      <div v-else class="flex basis-full flex-wrap items-center gap-2">
        <span class="text-caption text-muted-foreground">Grid lined up.</span>
        <AppButton variant="primary" size="sm" label="Trace the walls" @click="emit('trace-walls')" />
        <AppButton variant="ghost" fill="muted" size="sm" label="Find walls in the picture" :loading="finding" @click="emit('find-walls')" />
      </div>
      <MapPictureControls
        class="basis-full"
        :has-picture="hasPicture"
        :moving="moving"
        :battle-map="battleMap"
        :busy="busy"
        @upload="emit('upload', $event)"
        @remove="emit('remove')"
        @line-up="emit('line-up')"
        @update:battle-map="emit('update:battleMap', $event)"
      />
    </template>
  </CartographerOptionsSlip>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import CartographerOptionsSlip from "@/cartographer/components/CartographerOptionsSlip.vue";
import PictureGridFields from "@/cartographer/public/components/PictureGridFields.vue";
import MapPictureControls from "@/components/locations/map/MapPictureControls.vue";
import type { ImageSize } from "@/lib/mapImport/pictureGrid";
import type { GridCalibration } from "@/types/location.types";

defineProps<{
  hasPicture: boolean;
  calibrated: boolean;
  moving: boolean;
  battleMap: boolean;
  busy: boolean;
  /** The picture is being read for its walls. */
  finding?: boolean;
  liningUp: boolean;
  /** The picture's pixel size, known once it has loaded. */
  natural: ImageSize | null;
}>();

/** The grid as it is being lined up; written back only by Done. */
const draft = defineModel<GridCalibration | null>("draft", { default: null });
const boxMode = defineModel<boolean>("boxMode", { default: false });

const emit = defineEmits<{
  upload: [file: File];
  remove: [];
  "line-up": [];
  /** The grid is lined up: go to Drawing with the Angled wall tool (frame 02). */
  "trace-walls": [];
  /** Look for the walls in the picture (#1197): a proposal laid over it, kept or dropped by the DM. */
  "find-walls": [];
  done: [];
  cancel: [];
  "update:battleMap": [value: boolean];
}>();
</script>
