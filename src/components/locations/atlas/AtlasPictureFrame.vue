<template>
  <!--
    The square in the details card (design 13, frames 03, 13 and 15) as it looks: the picture button with its play
    badge, or in low art the "Picture" button. What it opens, and what else sits on it, is the caller's.
  -->
  <div class="group relative shrink-0" :class="compact ? 'size-16' : 'size-23'" data-testid="picture-square">
    <!-- Low art (#1179): nothing of the picture is fetched until this is pressed. -->
    <AppButton
      v-if="lowArt && (nook || still)"
      variant="dashed"
      size="xs"
      :icon="IconImage"
      label="Picture"
      @click="emit('open', $event)"
    />

    <AppButton
      v-else-if="hasPicture"
      variant="picture"
      size="picture"
      class="size-full"
      :aria-label="nook ? `Play the Book Nook of ${name}` : `Open the picture of ${name}`"
      @click="emit('open', $event)"
    >
      <FocalImage v-if="still" :src="still" :alt="name" format="square" :render-width="200" :focal-point="null" />
      <span
        v-if="nook"
        class="absolute bottom-1 right-1 flex size-6 items-center justify-center rounded-full bg-card/90 text-foreground"
        data-testid="play-badge"
        aria-hidden="true"
      >
        <IconPlay class="size-3" />
      </span>
    </AppButton>

    <slot />
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { IconImage, IconPlay } from "@/lib/icons";

const { still, nook, lowArt, name, hasPicture, compact = false } = defineProps<{
  still: string | null;
  nook: boolean;
  lowArt: boolean;
  name: string;
  hasPicture: boolean;
  /** The phone sheet's 4rem square instead of the card's 92px one. */
  compact?: boolean;
}>();
const emit = defineEmits<{ open: [event: MouseEvent] }>();
</script>
