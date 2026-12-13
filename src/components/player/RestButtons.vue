<template>
  <RestCallNotice :called="isDeadHero(member) ? null : member.rest_called" :disabled="resting" @take="openRest" />
  <div class="flex items-center gap-1">
    <AppButton
      variant="subtle"
      size="toolbar"
      :icon="IconMoon"
      icon-size="xs"
      tooltip="Short Rest"
      aria-label="Rest"
      :disabled="resting"
      @click="openRest('short')"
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
      @click="openRest('long')"
    >
      <span class="text-label">Sleep</span>
    </AppButton>
  </div>

  <RestDialog
    :member="member"
    :mode="restDialog"
    :effective-spell-slots="member.spell_slots"
    :recharged="recharged"
    @close="restDialog = null"
    @done-recharged="recharged = []"
    @confirm="onRestConfirm"
  />

  <RestSaveDialog :open="saves !== null" :prompts="saves === null ? [] : saves" :results="saveResults" :rolling="rollingSave" @close="saves = null" @roll="rollSave" />
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { IconMoon, IconSun } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import RestCallNotice from "@/components/player/RestCallNotice.vue";
import RestDialog from "@/components/player/RestDialog.vue";
import RestSaveDialog from "@/components/player/RestSaveDialog.vue";
import { useRestSaves } from "@/composables/party/useRestSaves";
import { useTakeRest } from "@/composables/party/useTakeRest";
import { useToast } from "@/composables/useToast";
import type { EffectPrompt } from "@/rules/effectPrompts";
import { isDeadHero } from "@/rules/heroHp";
import type { ItemRecharged } from "@/rules/items/itemRules";
import type { PartyMember } from "@/types/party.types";

// The member is read again before a rest's saves are asked for (a rest moves a tracker, and a tracker decides what applies), so the
// prop is the character as the rest left it, and the saves are judged by the same answers the sheet's own save buttons give.
const props = defineProps<{ member: PartyMember }>();
const { takeRest } = useTakeRest(() => props.member);
const { promptsFor, rollSave: rollRestSave } = useRestSaves();
const saves = ref<EffectPrompt[] | null>(null);
const saveResults = ref<Record<string, { total: number; passed: boolean }>>({});
const rollingSave = ref(false);
const toast = useToast();
const resting = ref(false);
const restDialog = ref<"short" | "long" | null>(null);
const recharged = ref<ItemRecharged[]>([]);
/** Whether the open dialog answers a rest the DM called, however it was opened. */
const answering = ref(false);

function openRest(mode: "short" | "long") {
  restDialog.value = mode;
  answering.value = props.member.rest_called === mode;
}

// The DM took it, or cancelled it, while this dialog was open.
watch(
  () => props.member.rest_called,
  (called) => {
    if (answering.value && restDialog.value !== null && called !== restDialog.value) restDialog.value = null;
  },
);

/** Opens the saves the rest calls for, when it calls for any. */
async function askRestSaves(rest: "short" | "long") {
  await nextTick();
  const prompts = await promptsFor(props.member, rest);
  saveResults.value = {};
  saves.value = prompts.length > 0 ? prompts : null;
}

async function rollSave(prompt: EffectPrompt) {
  rollingSave.value = true;
  try {
    const total = await rollRestSave(props.member, prompt);
    if (total !== null) saveResults.value = { ...saveResults.value, [prompt.key]: { total, passed: total >= prompt.dc } };
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't roll the save."));
  } finally {
    rollingSave.value = false;
  }
}

async function onRestConfirm(hitDice: Record<string, number>, healing: number | "full") {
  const rest = restDialog.value;
  if (rest === null) return;
  restDialog.value = null;
  resting.value = true;
  const outcome = await takeRest(props.member, rest, { hitDice, healing }, { onlyIfCalled: answering.value });
  if (outcome.status === "rest-refused") {
    toast.error(toast.fromError(outcome.error, "Couldn't finish the rest."));
    resting.value = false;
    return;
  }
  recharged.value = outcome.recharged;
  // The rest is taken from here on, so what fails now says what is left to do.
  if (outcome.status === "sheet-not-saved") {
    toast.error(`The rest is done, but hit points and conditions were not saved. Set them on the sheet. ${toast.fromError(outcome.error, "")}`.trim());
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
