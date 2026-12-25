<template>
  <section
    class="move-sheet"
    :class="[`state-${(walk ?? straight)?.state}`, inline ? 'is-inline' : 'is-bottom']"
    data-slip
    role="group"
    aria-label="Confirm your move"
    data-testid="map-move-sheet"
  >
    <div class="head">
      <p class="ask">Move here?</p>
      <p v-if="walk" class="feet" :aria-label="walk.label" data-testid="map-move-feet">{{ walk.feetText }}</p>
    </div>
    <p v-if="!walk" class="no-way" data-testid="map-move-no-way">There is no way there on foot.</p>
    <div class="buttons">
      <AppButton variant="outline" size="lg" class="btn" :class="{ 'is-wide': !walk }" label="Cancel" data-testid="map-move-cancel" @click="emit('cancel')" />
      <AppButton v-if="walk" variant="primary" size="lg" class="btn" label="Move" :disabled="busy" data-testid="map-move-confirm" @click="emit('move', 'walk')" />
      <!-- The quieter second choice: a creature may fly, jump, climb or teleport. -->
      <AppButton
        v-if="straight"
        :variant="walk ? 'ghost' : 'outline'"
        size="lg"
        class="btn is-wide"
        :label="`Go straight there · ${straight.feetText}`"
        :disabled="busy"
        data-testid="map-move-straight"
        @click="emit('move', 'straight')"
      />
    </div>
    <p v-if="!inline" class="hint">Tap your token, then a square. Drag works too.</p>
  </section>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import type { OwnChoice } from "@/components/player/playerMapMove";

/**
 * "Move here?" (#1125 frame 14): the feet against the speed, in gilt within it and amber or red past it, with a
 * Cancel and a gilt Move. A bottom sheet on a phone, an inline slip over the map on a tablet. With something in the
 * way (#1479) Move goes round it and a second button goes straight; with no way on foot only the second is offered.
 */
defineProps<{
  walk: OwnChoice["walk"];
  straight: OwnChoice["straight"];
  inline?: boolean;
  busy?: boolean;
}>();
const emit = defineEmits<{ cancel: []; move: [way: keyof OwnChoice] }>();
</script>

<style scoped>
.move-sheet {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.875rem 1rem;
  background: var(--card);
  color: var(--card-foreground);
  border-top: 1px solid var(--border);
  --feet-ink: var(--primary);
}
.is-bottom {
  padding-bottom: calc(0.875rem + env(safe-area-inset-bottom));
}
.is-inline {
  position: absolute;
  left: 50%;
  bottom: 1rem;
  transform: translateX(-50%);
  width: min(22rem, calc(100% - 2rem));
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.5);
}
.state-dash {
  --feet-ink: var(--color-tone-caution);
}
.state-beyond {
  --feet-ink: var(--color-tone-danger);
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}
.ask {
  font-family: var(--font-cinzel, "Cinzel", serif);
  font-weight: 700;
  font-size: 1.0625rem;
}
.feet {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--feet-ink);
}
.buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}
.btn {
  min-height: 2.875rem;
}
.is-wide {
  grid-column: 1 / -1;
}
.no-way {
  font-size: 0.9375rem;
}
.hint {
  text-align: center;
  font-size: 0.8125rem;
  color: var(--muted-foreground);
}
</style>
