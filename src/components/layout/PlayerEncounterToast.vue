<template>
  <Transition name="toast">
    <div
      v-if="show"
      class="fixed top-16 right-4 z-50 w-full max-w-sm pr-safe"
    >
      <!-- Mobile: tap navigates to encounter view -->
      <RouterLink
        :to="{ name: 'player-encounter' }"
        class="md:hidden rounded-lg border border-tone-success/40 bg-card shadow-xl px-4 py-3 flex items-start gap-3"
        @click="show = false"
      >
        <IconEncounter class="h-4 w-4 text-ink-success shrink-0 mt-0.5" />
        <div class="flex-1 min-w-0">
          <p class="text-label-lg font-semibold text-ink-success">
            {{ needsRoll ? "Roll your initiative" : "Encounter Started!" }}
          </p>
          <p class="text-body text-foreground mt-0.5">
            {{ needsRoll ? "Your DM has started a live encounter. Tap to roll." : "Your DM has started a live encounter. Tap to join." }}
          </p>
        </div>
        <AppButton
          variant="ghost"
          size="inline"
          :icon="IconClose"
          ariaLabel="Dismiss"
          class="shrink-0"
          @click.prevent="show = false"
        />
      </RouterLink>
      <!-- Tablet+: tap dismisses (panel already opened automatically) -->
      <div
        class="hidden md:flex rounded-lg border border-tone-success/40 bg-card shadow-xl px-4 py-3 items-start gap-3"
      >
        <IconEncounter class="h-4 w-4 text-ink-success shrink-0 mt-0.5" />
        <div class="flex-1 min-w-0">
          <p class="text-label-lg font-semibold text-ink-success">Encounter Started!</p>
          <p class="text-body text-foreground mt-0.5">Live encounter panel opened on the left.</p>
        </div>
        <AppButton
          variant="ghost"
          size="inline"
          :icon="IconClose"
          ariaLabel="Dismiss"
          class="shrink-0"
          @click="show = false"
        />
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/** Tells a player mid-session that a fight has started. When to show it, and for how long, is the layout's call. */
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconClose, IconEncounter } from "@/lib/icons";

const { needsRoll } = defineProps<{ needsRoll: boolean }>();
const show = defineModel<boolean>("show", { required: true });
</script>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: transform 0.25s ease, opacity 0.25s ease;
}
.toast-enter-from,
.toast-leave-to {
  transform: translateY(-0.5rem);
  opacity: 0;
}
</style>
