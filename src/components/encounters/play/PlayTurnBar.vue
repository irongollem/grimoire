<template>
  <div
    class="flex shrink-0 items-center gap-2 border-t border-border bg-card px-2 py-2"
    data-testid="turn-bar"
  >
    <AppButton
      variant="outline"
      size="icon-sm"
      :class="ICON_TOUCH_TARGET"
      :icon="IconChevronLeft"
      aria-label="Previous turn"
      :tooltip="store.canPrevTurn ? undefined : FIRST_TURN_NOTE"
      :disabled="store.busy || !store.canPrevTurn"
      @click="emit('prev')"
    />
    <AppButton
      variant="menu"
      size="well"
      class="min-w-0 flex-1"
      aria-label="Open the active combatant"
      @click="emit('open-active')"
    >
      <CombatantPortrait v-if="active" :combatant="active" :factions="store.factions" size="md" />
      <span class="min-w-0 leading-tight">
        <span class="block truncate text-label-lg font-bold text-foreground">{{ active?.name }}</span>
        <span class="block text-caption font-normal text-muted-foreground">
          Round {{ store.round }} · {{ store.activeIndex + 1 }} of {{ store.sortedCombatants.length }}
          <!-- The switch is in More, so the bar says while it is on. -->
          <template v-if="autopilot"> · <span data-testid="turn-bar-autopilot-on">Autopilot on</span></template>
        </span>
      </span>
    </AppButton>
    <AppButton
      variant="primary"
      size="lg"
      :icon-right="IconChevronRight"
      label="Next turn"
      :loading="store.busy"
      @click="emit('next')"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The one bar's foot on a phone (#1437 run screen), pinned above the bottom nav: Previous / the active combatant
 * (round, place in the order, and "Autopilot on" while it is) / Next turn, all at thumb size. The centre opens the
 * active combatant's card. It replaces `RunnerTurnBar`, with the round portrait that knows wild shape.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { ICON_TOUCH_TARGET } from "@/components/common/controls/appButtonVariants";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { FIRST_TURN_NOTE } from "@/lib/encounters/runnerBack";
import { IconChevronLeft, IconChevronRight } from "@/lib/icons";
import { useEncounterRunStore } from "@/stores/encounterRun";
import CombatantPortrait from "../CombatantPortrait.vue";

const emit = defineEmits<{
  prev: [];
  next: [];
  "open-active": [];
}>();

const store = useEncounterRunStore();
const autopilot = useRunnerAutopilot();
const active = computed(() => store.activeCombatant);
</script>
