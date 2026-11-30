<template>
  <RollOffersPrompt />
  <AppModal
    :open="open"
    size="md"
    labelled-by="manual-roll-title"
    :backdrop-dismiss="false"
    @close="cancel"
  >
    <div class="shrink-0 px-5 pt-5 pb-3">
      <h2
        id="manual-roll-title"
        class="text-heading-sm font-bold text-foreground"
      >
        Enter your dice roll
      </h2>
      <p class="mt-1 text-body text-muted-foreground leading-snug">
        {{ pending?.label }}: roll your physical dice and enter the result{{
          totalDice > 1 ? "s" : ""
        }}.
      </p>
      <RollPromptNotes
        v-if="pending && (pending.reasons.length > 0 || pending.offers.length > 0)"
        v-model:accepted="accepted"
        class="mt-3"
        :reasons="pending.reasons"
        :offers="pending.offers"
      />
    </div>

    <!-- Scrolls: a big damage roll is one row per die size, each wrapping to as
         many inputs as there are dice, so 20d6 is far taller than a phone. The
         Submit button below must stay reachable. -->
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3 space-y-3">
      <div
        v-for="row in rows"
        :key="row.key"
        class="flex items-center gap-2"
      >
        <span
          class="w-14 shrink-0 text-label-lg font-semibold uppercase text-muted-foreground"
        >
          {{ rowName(row) }}
        </span>
        <div class="flex flex-wrap gap-1.5">
          <AppInput
            v-for="(_, i) in row.inputs"
            :key="i"
            v-model.number="row.inputs[i]"
            type="number"
            :min="1"
            :max="row.sides"
            :placeholder="'1–' + row.sides"
            size="body-xs"
            align="center"
            :block="false"
            class="w-16 font-mono"
          />
        </div>
        <span
          v-if="row.hint"
          class="ml-1 text-eyebrow text-muted-foreground"
        >
          {{ row.hint }}
        </span>
      </div>

      <div v-if="modifier !== 0" class="pt-1 text-caption text-muted-foreground">
        Modifier: <span class="font-semibold text-foreground">{{
          modifier > 0 ? `+${modifier}` : modifier
        }}</span>
      </div>
      <div class="text-caption text-muted-foreground">
        Running total:
        <span class="font-semibold text-foreground">{{ runningTotal }}</span>
        <span v-if="!allFilled" class="italic"> (incomplete)</span>
      </div>
    </div>

    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5 pt-2">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="cancel" />
      <AppButton
        variant="primary"
        size="sm"
        label="Submit"
        :disabled="!allFilled"
        @click="submit"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * `backdropDismiss: false`, for the same reason as `ConfirmDialog` (#746): the
 * app is *waiting* on this roll, so a stray click beside the panel should not
 * silently abandon whatever asked for it. Escape still cancels — resolving
 * null, which every caller already handles as "no roll".
 *
 * Offers are ticked here too: the faces asked for follow the plan the ticks
 * make (a ticked advantage turns the d20 into two, a ticked die adds a row),
 * and typed faces survive a tick. The digital roll's own prompt, which has
 * ticks but no faces, is mounted beside this one so one mount point serves both.
 */
import { computed, ref, watch } from "vue";
import { planPending, usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { buildPromptRows, rowsComplete, rowsToFaces, type PromptRow } from "@/lib/dice/promptRows";
import { activeDiceRules } from "@/systems/registry";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import RollOffersPrompt from "./RollOffersPrompt.vue";
import RollPromptNotes from "./RollPromptNotes.vue";

const { pending, answerRollPrompt } = usePromptedRoll();
const rules = activeDiceRules();

const open = computed(() => pending.value !== null && pending.value.physical);
const accepted = ref<string[]>([]);
const rows = ref<PromptRow[]>([]);

const plan = computed(() => (pending.value ? planPending(pending.value, accepted.value) : null));

// A new roll starts clean; a tick keeps what was typed (rows are rebuilt from the plan).
watch(pending, () => {
  accepted.value = [];
  rows.value = [];
});

watch(
  [pending, plan],
  ([p, pl]) => {
    if (!p || !pl || !p.physical) {
      rows.value = [];
      return;
    }
    rows.value = buildPromptRows(rules, p.counts, pl, rows.value);
  },
  { immediate: true },
);

const totalDice = computed(() => rows.value.reduce((s, r) => s + r.inputs.length, 0));
const allFilled = computed(() => rowsComplete(rows.value));
const modifier = computed(() => plan.value?.modifier ?? 0);

function rowName(row: PromptRow): string {
  if (row.bonus === null) return `d${row.sides}`;
  return `${row.bonus === 1 ? "+" : "-"}d${row.sides}`;
}

const runningTotal = computed(() => {
  const p = pending.value;
  const pl = plan.value;
  if (!p || !pl) return 0;
  const { faces, bonus, bonusFaces } = rowsToFaces(rows.value);
  return rules.score(p.counts, pl.modifier, pl.mode, faces, { bonus, bonusFaces, floor: pl.floor }).total;
});

function submit() {
  if (!allFilled.value) return;
  const { faces, bonusFaces } = rowsToFaces(rows.value);
  answerRollPrompt({ accepted: [...accepted.value], faces, bonusFaces });
}

function cancel() {
  answerRollPrompt(null);
}
</script>
