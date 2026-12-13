import { computed, nextTick, ref } from "vue";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { HP_MAX_UNKNOWN, useHpMax } from "@/composables/party/useHpMax";
import { useParty, useUpdatePartyMember } from "@/composables/party/useParty";
import { useRestSaves } from "@/composables/party/useRestSaves";
import { useTakeRest, type RestOutcome, type RestSpend } from "@/composables/party/useTakeRest";
import { isRuleEffectivelyEnabled, useOptionalRules } from "@/composables/rules/useOptionalRules";
import { useToast } from "@/composables/useToast";
import { dyingStatus } from "@/rules/dying";
import type { EffectPrompt } from "@/rules/effectPrompts";
import { formatItemRecharged } from "@/rules/items/itemRules";
import { useCampaignStore } from "@/stores/campaign";
import type { PartyMember } from "@/types/party.types";

type Rest = "short" | "long";

/** A dead character takes no rest: a long one would give it back its hit points. Only Revive brings it back. */
export const isDeadHero = (member: PartyMember): boolean =>
  dyingStatus(member.current_hp, { successes: member.death_save_successes, failures: member.death_save_failures }) === "dead";

const names = (members: readonly PartyMember[]) => members.map((m) => m.name || "Unnamed").join(", ");

/**
 * Rests for several heroes at once, and the rests the DM has called (`party_members.rest_called`). One rest RPC per hero per
 * rest, ever: a call runs none, and a hero is never retried once the server has taken the rest.
 */
export function usePartyRest() {
  const { data: party } = useParty();
  const { takeRest } = useTakeRest();
  const { promptsFor, rollSave: rollOwnSave } = useRestSaves();
  const { readyToWrite } = useHpMax();
  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const campaign = useCampaignStore();
  const rules = useOptionalRules();
  const toast = useToast();
  const run = useTestRun();

  const busy = ref(false);
  const saveQueue = ref<{ member: PartyMember; prompts: EffectPrompt[] }[]>([]);
  const saveResults = ref<Record<string, { total: number; passed: boolean }>>({});
  const rollingSave = ref(false);
  /** The hero whose saves are being asked; the next one follows when this dialog is closed. */
  const pendingSave = computed(() => saveQueue.value[0] ?? null);

  const current = (member: PartyMember): PartyMember => party.value?.find((m) => m.id === member.id) ?? member;

  /** One action at a time, and none in a test run. */
  async function act(work: () => Promise<void>): Promise<void> {
    if (busy.value || run.active()) return;
    busy.value = true;
    try {
      await work();
    } catch (e) {
      toast.error(toast.fromError(e, "Couldn't finish that."));
    } finally {
      busy.value = false;
    }
  }

  /** Asked after every rest is taken, on the hero as the rest left it (a rest moves a tracker, which decides what applies). */
  async function queueSaves(rested: readonly PartyMember[], rest: Rest): Promise<void> {
    await nextTick();
    const failed: PartyMember[] = [];
    for (const member of rested) {
      try {
        const prompts = await promptsFor(current(member), rest);
        if (prompts.length) saveQueue.value.push({ member: current(member), prompts });
      } catch {
        failed.push(member);
      }
    }
    if (failed.length) toast.error(`The rest is done, but its saves could not be asked for: ${names(failed)}.`);
  }

  /** One hero after another; a hero that fails is named at the end and the rest still get theirs. */
  async function take(members: readonly PartyMember[], rest: Rest, spend?: RestSpend): Promise<void> {
    if (rest === "long" && !(await readyToWrite())) {
      toast.error(HP_MAX_UNKNOWN);
      return;
    }
    const done: { member: PartyMember; outcome: Exclude<RestOutcome, { status: "rest-refused" }> }[] = [];
    const refused: { member: PartyMember; error: unknown }[] = [];
    for (const member of members) {
      const outcome = await takeRest(current(member), rest, spend);
      if (outcome.status === "rest-refused") refused.push({ member, error: outcome.error });
      else done.push({ member, outcome });
    }
    summarise(rest, done, refused);
    await queueSaves(done.map((d) => d.member), rest);
  }

  function summarise(
    rest: Rest,
    done: readonly { member: PartyMember; outcome: Exclude<RestOutcome, { status: "rest-refused" }> }[],
    refused: readonly { member: PartyMember; error: unknown }[],
  ): void {
    const label = rest === "long" ? "Long rest" : "Short rest";
    const saved = done.filter((d) => d.outcome.status === "rested").map((d) => d.member);
    const unsaved = done.filter((d) => d.outcome.status === "sheet-not-saved").map((d) => d.member);
    const lines: string[] = [];
    if (saved.length) lines.push(`${label} taken by ${names(saved)}.`);
    if (unsaved.length) lines.push(`${names(unsaved)} rested, but hit points and conditions were not saved. Set them on the sheet, and do not rest them again.`);
    if (refused.length) lines.push(`${names(refused.map((r) => r.member))} did not rest and can try again. ${toast.fromError(refused[0].error, "")}`.trim());
    if (unsaved.length || refused.length) toast.error(lines.join(" "));
    else if (lines.length) toast.success(lines.join(" "));
    const items = done.flatMap((d) => d.outcome.recharged.map((row) => `${d.member.name}: ${formatItemRecharged(row)}`));
    if (items.length) toast.info(`Items recharged. ${items.join("; ")}.`);
  }

  /** Sets the call on each hero's row; the hero spends their dice from the sheet. A short call never replaces a long one. */
  async function call(members: readonly PartyMember[], rest: Rest): Promise<void> {
    const called: PartyMember[] = [];
    const failed: PartyMember[] = [];
    const stillLong: PartyMember[] = [];
    for (const member of members.filter((m) => !isDeadHero(m))) {
      if (rest === "short" && current(member).rest_called === "long") {
        stillLong.push(member);
        continue;
      }
      try {
        await updateMember({ id: member.id, update: { rest_called: rest } });
        called.push(member);
      } catch {
        failed.push(member);
      }
    }
    if (failed.length) toast.error(`Could not call the rest for ${names(failed)}.`);
    if (stillLong.length) toast.info(`${names(stillLong)} still has a long rest to take.`);
    if (called.length) toast.success(`${rest === "long" ? "Long" : "Short"} rest called for ${names(called)}.`);
  }

  /** The rest at once, with no dice spent. */
  const restNow = (members: readonly PartyMember[], rest: Rest) => act(() => take(members.filter((m) => !isDeadHero(m)), rest));

  const callRest = (members: readonly PartyMember[], rest: Rest) => act(() => call(members, rest));

  /** Applies at once, except under Slow Natural Healing, where a long rest spends dice and so has to be called. */
  const longRest = (members: readonly PartyMember[]) =>
    act(async () => {
      if (campaign.activeCampaignId && rules.data.value === undefined) await rules.suspense();
      if (campaign.activeCampaignId && rules.data.value === undefined) throw new Error("The table's rules have not loaded. Try again.");
      if (isRuleEffectivelyEnabled(rules.data.value, "slow_natural_healing")) await call(members, "long");
      else await take(members.filter((m) => !isDeadHero(m)), "long");
    });

  /** Takes a called rest for its hero. Refused when the call is gone: the hero's own sheet may have taken it meanwhile. */
  const takeFor = (member: PartyMember, rest: Rest, spend: RestSpend) =>
    act(async () => {
      if (current(member).rest_called !== rest) {
        toast.info(`${member.name} is no longer waiting for that rest.`);
        return;
      }
      await take([member], rest, spend);
    });

  const cancelCall = (members: readonly PartyMember[]) =>
    act(async () => {
      const failed: PartyMember[] = [];
      for (const member of members) {
        try {
          await updateMember({ id: member.id, update: { rest_called: null } });
        } catch {
          failed.push(member);
        }
      }
      if (failed.length) toast.error(`Could not cancel the call for ${names(failed)}.`);
    });

  async function rollSave(prompt: EffectPrompt): Promise<void> {
    const pending = pendingSave.value;
    if (!pending) return;
    rollingSave.value = true;
    try {
      const total = await rollOwnSave(current(pending.member), prompt);
      if (total !== null) saveResults.value = { ...saveResults.value, [prompt.key]: { total, passed: total >= prompt.dc } };
    } catch (e) {
      toast.error(toast.fromError(e, "Couldn't roll the save."));
    } finally {
      rollingSave.value = false;
    }
  }

  function closeSaves(): void {
    saveQueue.value = saveQueue.value.slice(1);
    saveResults.value = {};
  }

  return { busy, longRest, restNow, callRest, takeFor, cancelCall, pendingSave, saveResults, rollingSave, rollSave, closeSaves };
}
