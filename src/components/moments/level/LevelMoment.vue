<template>
  <!-- A level gained (#1299): the whole screen on a phone (frame Level), a dialog on a tablet or laptop (frame LevelDialog). -->
  <AppModal
    :open="true"
    :size="isMobile ? 'full' : 'sm'"
    align="sheet"
    :panel-class="isMobile ? 'h-full rounded-none border-0' : 'rounded-xl'"
    label="You've gained a level"
    @close="emit('later')"
  >
    <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-y-auto px-6 py-10 text-center" data-testid="level-moment">
      <h1 class="text-heading-lg font-bold text-foreground">You've gained a level</h1>
      <p class="font-cinzel text-display leading-none text-primary" data-testid="level-number" aria-hidden="true">{{ moment.level }}</p>
      <p class="text-heading-sm font-bold text-foreground">{{ moment.name }}</p>
      <p class="text-body text-foreground">{{ levelSentence(moment.level) }}</p>
      <div class="mt-6 flex w-full max-w-xs flex-col items-center gap-2">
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
import AppModal from "@/components/common/overlays/AppModal.vue";
import { useIsMobile } from "@/composables/useBreakpoint";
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
