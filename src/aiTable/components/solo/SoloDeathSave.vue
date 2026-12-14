<template>
  <!-- "At 0 hit points your turn is one roll, yours as always: the death save." (Solo Table canvas, frame 16)
       It takes the place of the turn's controls: a character who is down can do nothing else. -->
  <section class="flex flex-col gap-3 border-b border-border px-4 py-3.5" aria-label="Your death save" data-testid="solo-death-save">
    <div class="flex items-baseline justify-between gap-2">
      <h2 class="text-heading-sm font-bold text-destructive">You are dying</h2>
      <span class="text-caption text-muted-foreground">Round {{ round }}</span>
    </div>
    <div class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-eyebrow text-muted-foreground">Successes</span>
        <span class="flex gap-1.5" role="img" :aria-label="`${successes} of 3 successes`">
          <i v-for="n in 3" :key="n" class="size-3 rotate-45 border" :class="n <= successes ? 'border-tone-success bg-tone-success' : 'border-input'" />
        </span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-eyebrow text-muted-foreground">Failures</span>
        <span class="flex gap-1.5" role="img" :aria-label="`${failures} of 3 failures`">
          <i v-for="n in 3" :key="n" class="size-3 rotate-45 border" :class="n <= failures ? 'border-destructive bg-destructive' : 'border-input'" />
        </span>
      </div>
    </div>
    <p class="text-caption text-muted-foreground">Roll a d20: 10 or more is a success, less a failure. A 1 is two failures; a 20 puts you back on your feet with 1 hit point.</p>
    <!-- The same card as any roll of yours: the DM's ruling, the pick, advantage and disadvantage are decided there. -->
    <SoloRollAsk
      :ask="ASK"
      :bonus="check ? check.bonus : null"
      :modes="check?.modes"
      :reasons="check?.reasons"
      :one-shots="check?.oneShots"
      :offers="check?.offers"
      :floor="check?.floor"
      :busy="busy"
      @roll="(answer) => emit('rolled', answerTotal(answer), answer.atTable)"
    />
  </section>
</template>

<script setup lang="ts">
import SoloRollAsk from "./SoloRollAsk.vue";
import type { CheckBonus } from "@/aiTable/lib/checkBonus";
import type { RollAsk } from "@/aiTable/lib/soloTypes";
import { answerTotal } from "@/aiTable/lib/tableRoll";

const ASK: RollAsk = { label: "Death save", kind: "save", ability: "con", skill: null };

const { round, successes, failures, check = null, busy = false } = defineProps<{
  round: number;
  successes: number;
  failures: number;
  /** What the engine says of the death save (modes, reasons, a DM's ruling to claim); null until the character's rows have loaded. */
  check?: CheckBonus | null;
  busy?: boolean;
}>();
// The face the die kept (the higher with advantage, the lower with disadvantage, the one die otherwise).
const emit = defineEmits<{ rolled: [face: number, atTable: boolean] }>();
</script>
