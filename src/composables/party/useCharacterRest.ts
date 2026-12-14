import { nextTick, ref, watch } from "vue";
import { useRestSaves } from "@/composables/party/useRestSaves";
import { useTakeRest, type RestSpend } from "@/composables/party/useTakeRest";
import { useToast } from "@/composables/useToast";
import type { EffectPrompt } from "@/rules/effectPrompts";
import type { ItemRecharged } from "@/rules/items/itemRules";
import type { PartyMember } from "@/types/party.types";

type Rest = "short" | "long";

/**
 * One hero's own rest: the rest dialog, the rest itself, and what follows it (saves, recharged items). The sheet's rest
 * buttons and the Hearth's rest card share it, each rendering `RestDialog` and `RestSaveDialog` from what it returns.
 *
 * The member is read again before a rest's saves are asked for (a rest moves a tracker, and a tracker decides what applies),
 * so the getter is the character as the rest left it, and the saves are judged by the same answers the sheet's own save buttons give.
 */
export function useCharacterRest(member: () => PartyMember) {
  const { takeRest } = useTakeRest(member);
  const { promptsFor, rollSave: rollRestSave } = useRestSaves();
  const toast = useToast();

  const saves = ref<EffectPrompt[] | null>(null);
  const saveResults = ref<Record<string, { total: number; passed: boolean }>>({});
  const rollingSave = ref(false);
  const resting = ref(false);
  const restDialog = ref<Rest | null>(null);
  const recharged = ref<ItemRecharged[]>([]);
  /** Whether the open dialog answers a rest the DM called, however it was opened. */
  const answering = ref(false);

  function openRest(mode: Rest) {
    restDialog.value = mode;
    answering.value = member().rest_called === mode;
  }

  // The DM took it, or cancelled it, while this dialog was open.
  watch(
    () => member().rest_called,
    (called) => {
      if (answering.value && restDialog.value !== null && called !== restDialog.value) restDialog.value = null;
    },
  );

  /** Opens the saves the rest calls for, when it calls for any. */
  async function askRestSaves(rest: Rest) {
    await nextTick();
    const prompts = await promptsFor(member(), rest);
    saveResults.value = {};
    saves.value = prompts.length > 0 ? prompts : null;
  }

  async function rollSave(prompt: EffectPrompt) {
    rollingSave.value = true;
    try {
      const total = await rollRestSave(member(), prompt);
      if (total !== null) saveResults.value = { ...saveResults.value, [prompt.key]: { total, passed: total >= prompt.dc } };
    } catch (e) {
      toast.error(toast.fromError(e, "Couldn't roll the save."));
    } finally {
      rollingSave.value = false;
    }
  }

  async function run(rest: Rest, spend: RestSpend | undefined, onlyIfCalled: boolean) {
    resting.value = true;
    const outcome = await takeRest(member(), rest, spend, { onlyIfCalled });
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

  async function onRestConfirm(hitDice: Record<string, number>, healing: number | "full") {
    const rest = restDialog.value;
    if (rest === null) return;
    restDialog.value = null;
    await run(rest, { hitDice, healing }, answering.value);
  }

  /** Takes the rest the DM called without rolling any hit die; refused when the call was already answered or cancelled. */
  async function finishCalledRest() {
    const rest = member().rest_called;
    if (!rest) return;
    await run(rest, undefined, true);
  }

  return { saves, saveResults, rollingSave, resting, restDialog, recharged, openRest, rollSave, onRestConfirm, finishCalledRest };
}
