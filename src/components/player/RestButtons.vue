<template>
  <div class="flex items-center gap-1">
    <AppButton
      variant="subtle"
      size="toolbar"
      :icon="IconMoon"
      icon-size="xs"
      tooltip="Short Rest"
      aria-label="Rest"
      :disabled="resting"
      @click="restDialog = 'short'"
    >
      <span class="text-label">Rest</span>
    </AppButton>
    <AppButton
      variant="tinted"
      tone="primary"
      emphasis="soft"
      size="toolbar"
      :icon="IconSun"
      icon-size="xs"
      tooltip="Long Rest"
      aria-label="Sleep"
      :disabled="resting"
      @click="restDialog = 'long'"
    >
      <span class="text-label">Sleep</span>
    </AppButton>
  </div>

  <RestDialog
    :member="member"
    :mode="restDialog"
    :effective-spell-slots="member.spell_slots"
    @close="restDialog = null"
    @confirm="onRestConfirm"
  />

  <RestSaveDialog :open="saves !== null" :prompts="saves === null ? [] : saves" :results="saveResults" :rolling="rollingSave" @close="saves = null" @roll="rollSave" />
</template>

<script setup lang="ts">
import { nextTick, ref } from "vue";
import { IconMoon, IconSun } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import RestDialog from "@/components/player/RestDialog.vue";
import RestSaveDialog from "@/components/player/RestSaveDialog.vue";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { HP_MAX_UNKNOWN, useMemberHpMax } from "@/composables/party/useHpMax";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { savingThrowEntries } from "@/rules/characterChecks";
import { d20Subject } from "@/rules/d20";
import { restPrompts, type RestPrompt } from "@/rules/restPrompts";
import type { SaveAbility } from "@/types/statBlock.types";
import { useTakeSpellcastingRest, useUpdatePartyMember } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";

// The member is read again before a rest's saves are asked for (a rest moves a tracker, and a tracker decides what applies), so the
// prop is the character as the rest left it, and the saves are judged by the same answers the sheet's own save buttons give.
const props = defineProps<{ member: PartyMember }>();
const withRolls = useRollsAtTheRoll();
const { promptRoll } = usePromptedRoll();
const { ruleset } = useTableRuleset();
const saves = ref<RestPrompt[] | null>(null);
const saveResults = ref<Record<string, { total: number; passed: boolean }>>({});
const rollingSave = ref(false);

const { mutateAsync: updateMember } = useUpdatePartyMember();
const { hpWith, readyToWrite } = useMemberHpMax(() => props.member);
const { mutateAsync: takeSpellcastingRest } = useTakeSpellcastingRest();
const toast = useToast();
const resting = ref(false);
const restDialog = ref<"short" | "long" | null>(null);

/** Opens the saves the rest calls for, when it calls for any: what a character's features, conditions and table rules hold for this rest. */
async function askRestSaves(rest: "short" | "long") {
  await nextTick();
  const prompts = await withRolls(props.member, async (rolls) => restPrompts(d20Subject(rolls.creature()), rest, ruleset.value));
  saveResults.value = {};
  saves.value = prompts.length > 0 ? prompts : null;
}

/** One of the rest's saves, rolled as the sheet rolls that save: its ability modifier and proficiency, then what the engine adds. */
async function rollSave(prompt: RestPrompt) {
  rollingSave.value = true;
  try {
    const result = await withRolls(props.member, async (rolls) => {
      const scores = rolls.creature().abilityScores;
      const entry = scores === undefined ? undefined : savingThrowEntries(props.member, scores)?.[prompt.ability];
      if (entry === undefined) return null;
      return promptRoll({ counts: { 20: 1 }, label: `${prompt.ability.toUpperCase()} Save`, ...rolls.args(rolls.save(prompt.ability as SaveAbility), entry.bonus) });
    });
    if (result) saveResults.value = { ...saveResults.value, [prompt.key]: { total: result.total, passed: result.total >= prompt.dc } };
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't roll the save."));
  } finally {
    rollingSave.value = false;
  }
}

/** The hit points the rest leaves, from the maximum it leaves. Null when it heals nothing. */
async function healedHp(update: PartyMemberUpdate, healing: number | "full"): Promise<number | null> {
  if (healing === 0) return null;
  await nextTick();
  if (!(await readyToWrite())) throw new Error(HP_MAX_UNKNOWN);
  const hp = hpWith(update.conditions ?? undefined);
  return healing === "full" ? hp.max : Math.min(hp.max, hp.current + healing);
}

async function onRestConfirm(update: PartyMemberUpdate, hitDice: Record<string, number>, healing: number | "full") {
  const rest = restDialog.value;
  if (rest === null) return;
  restDialog.value = null;
  resting.value = true;
  try {
    // The rest comes first: it spends the hit dice and refuses what is not there, and the healing they rolled is written only
    // once it has succeeded (a refused die must not still heal). spell_slots/resources_used are restored server-side too, and
    // RestDialog does not emit them: `update` carries only non-spell fields.
    await takeSpellcastingRest({ partyMemberId: props.member.id, rest, hitDice });
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't finish the rest."));
    resting.value = false;
    return;
  }
  // The rest is taken from here on, and taking it again would tick every tracker again, so what fails now says what is left to do.
  try {
    const current_hp = await healedHp(update, healing);
    await updateMember({ id: props.member.id, update: current_hp === null ? update : { ...update, current_hp } });
  } catch (e) {
    toast.error(`The rest is done, but hit points and conditions were not saved. Set them on the sheet. ${toast.fromError(e, "")}`.trim());
  }
  try {
    await askRestSaves(rest);
  } catch (e) {
    toast.error(`The rest is done, but its saves could not be asked for. ${toast.fromError(e, "")}`.trim());
  } finally {
    resting.value = false;
  }
}
</script>
