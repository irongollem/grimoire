<template>
  <section v-if="mine.length > 0" class="flex flex-col gap-2" aria-label="Saves the DM asked for" data-testid="player-event-saves">
    <div
      v-for="save in mine"
      :key="keyOf(save)"
      class="flex flex-col gap-2 rounded-lg border border-primary bg-primary/5 px-4 py-3"
      data-testid="player-event-save"
    >
      <p class="text-body font-semibold text-foreground">{{ title(save) }}</p>
      <p v-if="mine.length > 1" class="text-caption text-muted-foreground">for {{ save.name }}</p>
      <p v-if="isSent(save)" class="text-body text-foreground" data-testid="event-save-rolled">You rolled {{ totalOf(save) }}.</p>
      <template v-else-if="totalOf(save) !== null">
        <p class="text-body text-foreground" data-testid="event-save-rolled">You rolled {{ totalOf(save) }}. It did not reach your DM.</p>
        <AppButton variant="primary" size="sm" label="Send again" :icon="IconDice" :loading="sending === keyOf(save)" @click="send(save)" />
      </template>
      <AppButton v-else variant="primary" size="sm" label="Roll" :icon="IconDice" :loading="sending === keyOf(save)" @click="roll(save)" />
    </div>
  </section>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { useEventSaves } from "@/composables/encounters/useEventSaves";
import { useParty } from "@/composables/party/useParty";
import { IconDice } from "@/lib/icons";
import { SAVE_STATS } from "@/rules/characterCreation";
import type { PendingSave } from "@/types/encounter.types";

/**
 * A save the DM asked of the player's own character (#911 wave 7): the event's name when the players may read it, the ability, and
 * a Roll button that rolls the character's own save (physical dice or digital) and sends only the total. The DC and whether it
 * passed are never shown: the DM judges.
 */
const { data: party } = useParty();
const { mine, totalOf, isSent, sending, roll, send, keyOf } = useEventSaves(() => party.value ?? []);

function title(save: PendingSave): string {
  const ability = SAVE_STATS.find((s) => s.key === save.ability)?.label ?? save.ability;
  return save.label === null ? `${ability} save` : `${save.label}: ${ability} save`;
}
</script>
