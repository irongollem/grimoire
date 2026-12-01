<template>
  <!-- Condition chips. `contents`, so each chip flows in the header's own
       rest-and-conditions row, and no conditions leaves no empty box. -->
  <div class="contents">

    <!-- Exhaustion (single chip with pip levels) -->
    <ExhaustionChip
      v-if="exhaustionLevel > 0"
      :level="exhaustionLevel"
      @update="setExhaustion"
    />

    <!-- Other condition chips -->
    <div
      v-for="cond in member.conditions.filter((c) => !isExhaustion(c))"
      :key="cond.name"
      class="flex items-center gap-1 rounded-2xl border border-destructive/40 bg-destructive/10 pl-2.5 pr-1 py-0.5"
    >
      <div class="flex flex-col">
        <span
          class="text-label-lg text-destructive leading-none"
          :title="getConditionDescription(cond.name, ruleset)"
        >{{ cond.name }}</span>
        <span v-if="describeConditionEnd(cond, () => null)" class="text-caption text-muted-foreground">{{ describeConditionEnd(cond, () => null) }}</span>
        <span v-if="cond.ongoing" class="text-caption text-muted-foreground">{{ describeOngoing(cond.ongoing) }}</span>
      </div>
      <button
        class="relative flex items-center justify-center w-4 h-4 rounded-full text-destructive/50 hover:text-destructive hover:bg-destructive/20 transition-colors text-sm leading-none before:absolute before:-inset-3.5 before:content-[''] md:before:hidden"
        title="Remove condition"
        @click="removeCondition(cond.name)"
      >×</button>
    </div>

    <!-- Active curses (read-only) -->
    <div
      v-for="curse in member.curses"
      :key="curse"
      class="flex items-center rounded-full border border-tone-arcane/30 bg-tone-arcane/10 px-2.5 py-0.5"
    >
      <span class="text-label-lg text-ink-arcane leading-none">{{ curse }}</span>
    </div>

    <!-- What a spell has put on the character, until it ends -->
    <ActiveEffectChips v-if="activeEffectsOf(member).length" :member="member" :mode="props.effects === 'detail' ? 'detail' : 'end'" />

  </div>

  <!-- Death saves (shown only at 0 HP) -->
  <div v-if="status === 'dead'" class="basis-full mt-1 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3" role="status">
    <p class="text-label-lg font-semibold text-destructive">Dead</p>
    <p class="text-caption text-muted-foreground mt-1">{{ member.name }} has failed three death saves. Only your DM can bring them back.</p>
  </div>
  <div v-else-if="status === 'stable'" class="basis-full mt-1 rounded-lg border border-border bg-muted/30 px-4 py-3" role="status">
    <p class="text-label-lg font-semibold text-foreground">Stable</p>
    <p class="text-caption text-muted-foreground mt-1">{{ member.name }} is out cold at 0 HP but no longer rolling death saves. Any healing wakes them. Any damage makes them dying again.</p>
  </div>
  <div v-else-if="status === 'dying'" class="basis-full mt-1 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3">
    <p class="text-label-lg font-semibold text-destructive mb-3">Death Saving Throws</p>
    <!-- Wraps: on a phone the pips and the roll button do not fit one row, and
         the button was pushed past the card edge where a thumb could not reach
         it, on exactly the screen a dying player is looking at. -->
    <div class="flex flex-wrap items-center gap-x-8 gap-y-3">
      <div>
        <p class="text-caption text-muted-foreground mb-1.5">Successes</p>
        <div class="flex gap-2">
          <button
            v-for="i in 3"
            :key="`s-${i}`"
            class="relative h-6 w-6 rounded-full border-2 transition-colors before:absolute before:-inset-2.5 before:content-[''] md:before:hidden"
            :class="i <= member.death_save_successes ? 'bg-elven-green border-elven-green' : 'border-border hover:border-elven-green/50'"
            @click="toggleDeathSave('success', i)"
          />
        </div>
      </div>
      <div>
        <p class="text-caption text-muted-foreground mb-1.5">Failures</p>
        <div class="flex gap-2">
          <button
            v-for="i in 3"
            :key="`f-${i}`"
            class="relative h-6 w-6 rounded-full border-2 transition-colors before:absolute before:-inset-2.5 before:content-[''] md:before:hidden"
            :class="i <= member.death_save_failures ? 'bg-destructive border-destructive' : 'border-border hover:border-destructive/50'"
            @click="toggleDeathSave('failure', i)"
          />
        </div>
      </div>
      <AppButton
        variant="tinted"
        tone="danger"
        emphasis="soft"
        size="sm"
        label="Roll death save"
        class="ml-auto"
        @click="rollDeathSave"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import {
  getConditionDescription,
  getExhaustionLevel,
  setExhaustionLevel,
  isExhaustion,
  withoutCondition,
} from "@/rules/conditions";
import { describeConditionEnd, describeOngoing } from "@/rules/conditionLabels";
import { activeEffectsOf } from "@/rules/activeEffects";
import ExhaustionChip from "@/components/common/statblock/ExhaustionChip.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";
import { deathSaveRollOutcome, dyingStatus } from "@/rules/dying";
import { boonDice } from "@/rules/fight/boons";

/** `effects`: whether what lasts on the character can be ended here (`end`) or only read (`detail`). */
// Loaded only for a character something lasts on: the chips read the effects' words from the mechanics editor's table, which a cold start has no use for.
const ActiveEffectChips = defineAsyncComponent(() => import("@/components/party/ActiveEffectChips.vue"));
const props = defineProps<{ member: PartyMember; effects?: "end" | "detail" }>();
const emit = defineEmits<{ roll: [result: { label: string; dice: number; modifier: number; total: number }] }>();

const { mutateAsync: updateMember } = useUpdatePartyMember();
const { sendRoll } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const { promptRoll } = usePromptedRoll();
const { ruleset } = useTableRuleset();
// A death save is a saving throw of its own kind, judged by the character's conditions and features. Mounted on the player
// home too, so the grants are read when the save is rolled, not when the sheet appears.
const withRolls = useRollsAtTheRoll();

const status = computed(() =>
  dyingStatus(props.member.current_hp, {
    successes: props.member.death_save_successes,
    failures: props.member.death_save_failures,
  }),
);

// ── Condition helpers ─────────────────────────────────────────────────────────

const exhaustionLevel = computed(() => getExhaustionLevel(props.member.conditions));

async function removeCondition(cond: string) {
  const updated = withoutCondition(props.member.conditions, cond);
  await updateMember({ id: props.member.id, update: { conditions: updated } });
}

async function setExhaustion(level: number) {
  const updated = setExhaustionLevel(props.member.conditions, level);
  await updateMember({ id: props.member.id, update: { conditions: updated } });
}

// ── Death saves ───────────────────────────────────────────────────────────────

async function toggleDeathSave(type: "success" | "failure", pip: number) {
  const current = type === "success" ? props.member.death_save_successes : props.member.death_save_failures;
  const newVal = pip === current ? pip - 1 : pip;
  const update = type === "success" ? { death_save_successes: newVal } : { death_save_failures: newVal };
  await updateMember({ id: props.member.id, update });
}

async function rollDeathSave() {
  // The features decide the roll (advantage, a save bonus); it waits for them rather than score on half of them.
  const r = await withRolls(props.member, (rolls) =>
    promptRoll({ counts: { 20: 1 }, label: "Death Save", silent: true, ...rolls.args(rolls.save("con", { kind: "death_save" }), 0) }),
  );
  if (!r) return;
  const d = r.breakdown.find(b => !b.dropped)!.val;
  // A floor on the roll raises the kept die, so a natural 1 or 20 is read from the roll's own flags, which see the natural die.
  const natural = r.isCrit ? 20 : r.isFumble ? 1 : d;
  // PHB "Bless": a death save is a saving throw, so each boon the sheet carries adds its die, which the player rolls as they rolled the
  // d20. A natural 1 or 20 decides on the d20 alone, so then nothing more is asked.
  // What the answer added to the die (the 2024 Exhaustion penalty, a feature's bonus and dice) counts toward the 10.
  let bonus = r.total - d;
  if (natural !== 1 && natural !== 20) {
    for (const die of boonDice(props.member.conditions, "save")) {
      const extra = await promptRoll({ counts: die.counts, modifier: 0, label: `${die.name} (death save)`, silent: true });
      if (extra) bonus += die.sign * extra.total + die.flat;
    }
  }
  const rolled = deathSaveRollOutcome(
    { successes: props.member.death_save_successes, failures: props.member.death_save_failures },
    props.member.conditions,
    natural,
    bonus,
  );
  const outcome = rolled.label;
  const update: PartyMemberUpdate = {
    death_save_successes: rolled.saves.successes,
    death_save_failures: rolled.saves.failures,
  };
  // A natural 20 brings them back up at 1 HP, awake.
  if (rolled.current_hp !== null) {
    update.current_hp = rolled.current_hp;
    update.conditions = rolled.conditions;
  }

  await updateMember({ id: props.member.id, update });
  // No name: the chat line already names the roller, which read "Ada rolled Ada · …".
  const label = `Death Save (${outcome})`;
  emit("roll", { label, dice: d, modifier: r.modifier, total: r.total });
  await sendRoll({ ...r, label }).catch((e) => reportChatFailure(e, "post the death save to the chat"));
}
</script>
