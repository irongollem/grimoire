<template>
  <!-- A level gained (#1299): the whole screen on a phone (frame Level), a dialog on a tablet or laptop (frame LevelDialog). -->
  <AppModal
    :open="true"
    :size="isMobile ? 'full' : 'sm'"
    panel-class="h-[92dvh] md:h-auto"
    label="You've gained a level"
    @close="emit('later')"
  >
    <div class="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pb-6 pt-3 text-center" data-testid="level-moment">
      <AppButton variant="ghost" size="icon-sm" :icon="IconClose" class="self-end" aria-label="Close" @click="emit('later')" />
      <p class="text-eyebrow text-primary">You've gained a level</p>
      <p class="sr-only">Level {{ moment.level }}</p>
      <LevelInitial :level="moment.level" class="my-4 w-full max-w-64 shrink-0" />
      <h1 class="text-heading-lg font-bold text-foreground">{{ moment.name }}</h1>
      <p class="mt-1 text-body italic text-muted-foreground">{{ levelSentence(moment.level) }}</p>
      <div class="min-h-6 flex-1" />
      <div class="flex w-full max-w-sm flex-col items-center gap-2">
        <AppButton
          variant="primary"
          size="lg"
          block
          :to="{ name: 'play-character-levelup', query: { memberId: moment.memberId } }"
          label="Choose what it brings"
          data-testid="level-choose"
          @click="emit('choose')"
        />
        <AppButton variant="ghost" size="lg" block label="Later" data-testid="level-later" @click="emit('later')" />
        <p v-if="isMobile" class="text-caption text-muted-foreground">It waits on your character sheet.</p>
      </div>
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import LevelInitial from "@/components/moments/level/LevelInitial.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import { IconClose } from "@/lib/icons";
import { levelSentence } from "@/lib/moments/arrivalCopy";
import type { LevelMoment } from "@/lib/moments/arrivals";

defineProps<{ moment: LevelMoment }>();
const emit = defineEmits<{
  /** They went to the wizard; the moment is spent. */
  choose: [];
  /** Later: nothing is stored, the level waits on the sheet and the Hearth. */
  later: [];
}>();
const isMobile = useIsMobile();
</script>
