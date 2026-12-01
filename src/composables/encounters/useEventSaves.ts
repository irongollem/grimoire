import { computed, ref, watch } from "vue";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import { useToast } from "@/composables/useToast";
import { supabase } from "@/lib/supabase";
import { savingThrowEntries } from "@/rules/characterChecks";
import { d20Subject, type D20Creature, type D20Extras } from "@/rules/d20";
import { effectPrompts, type EffectPrompt } from "@/rules/effectPrompts";
import { withFightEffects } from "@/rules/fight/fightEffects";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useAuthStore } from "@/stores/auth";
import type { AbilityKey } from "@/systems/dnd5e/engine/effects.types";
import type { SaveAbility } from "@/types/statBlock.types";
import type { PartyMember } from "@/types/party.types";
import type { PendingSave, RunCombatant } from "@/types/encounter.types";

/**
 * A character's own saving throw, rolled as the sheet rolls it: its ability modifier and proficiency, then what the engine adds, with
 * every roll mode it has, through the prompt that takes physical dice as well as digital. Null when the roll is cancelled or the
 * character has no such entry. Used by a rest's saves, a fight's event saves and a turn's saves.
 */
export function useOwnSaveRoll() {
  const withRolls = useRollsAtTheRoll();
  const { promptRoll } = usePromptedRoll();
  return (member: PartyMember, ability: AbilityKey): Promise<number | null> =>
    withRolls(member, async (rolls) => {
      const scores = rolls.creature().abilityScores;
      const entry = scores === undefined ? undefined : savingThrowEntries(member, scores)?.[ability];
      if (entry === undefined) return null;
      const result = await promptRoll({ counts: { 20: 1 }, label: `${ability.toUpperCase()} Save`, ...rolls.args(rolls.save(ability as SaveAbility), entry.bonus) });
      return result ? result.total : null;
    });
}

const keyOf = (save: Pick<PendingSave, "id" | "instance_id">) => `${save.id}:${save.instance_id}`;

/**
 * The saves the DM asked of this player's own character in the fight that is live (#911 wave 7). The player rolls it themselves
 * (physical or digital) and only the total goes up; the DC and the verdict stay with the DM. A total that was rolled but did not
 * reach the server is kept, so it can be sent again without rolling twice.
 */
export function useEventSaves(
  members: () => readonly PartyMember[],
) {
  const auth = useAuthStore();
  const toast = useToast();
  const rollOwn = useOwnSaveRoll();
  /** Totals rolled here and not yet confirmed by the server, by save. */
  const unsent = ref<Record<string, number>>({});
  const sending = ref<string | null>(null);

  const mine = computed<PendingSave[]>(() => {
    const own = auth.linkedPartyMemberId;
    const saves = liveState.value?.pending_saves;
    if (own === null || saves === undefined) return [];
    return saves.filter((s) => s.party_member_id === own);
  });

  /** What was rolled for a save, whether the server has it or not. */
  const totalOf = (save: PendingSave): number | null => (save.total !== null ? save.total : (unsent.value[keyOf(save)] ?? null));
  const isSent = (save: PendingSave): boolean => save.total !== null;

  async function send(save: PendingSave) {
    const total = totalOf(save);
    const encounterId = liveState.value?.encounter_id;
    if (total === null || encounterId === undefined) return;
    sending.value = keyOf(save);
    try {
      const { error } = await supabase.rpc("answer_event_save", { p_encounter_id: encounterId, p_pending_id: save.id, p_instance_id: save.instance_id, p_total: total });
      if (error) throw error;
      const state = liveState.value;
      if (state?.pending_saves) {
        liveState.value = { ...state, pending_saves: state.pending_saves.map((s) => (keyOf(s) === keyOf(save) ? { ...s, total } : s)) };
      }
      const rest = { ...unsent.value };
      delete rest[keyOf(save)];
      unsent.value = rest;
    } catch (e) {
      toast.error(toast.fromError(e, "Couldn't send your roll. Try again."));
    } finally {
      sending.value = null;
    }
  }

  /** Rolls the character's save and sends the total. A total that did not send is sent again with `send`, never rolled again. */
  async function roll(save: PendingSave) {
    const member = members().find((m) => m.id === save.party_member_id);
    if (member === undefined) return;
    try {
      const total = await rollOwn(member, save.ability);
      if (total === null) return;
      unsent.value = { ...unsent.value, [keyOf(save)]: total };
    } catch (e) {
      toast.error(toast.fromError(e, "Couldn't roll the save."));
      return;
    }
    await send(save);
  }

  return { mine, totalOf, isSent, sending, roll, send, keyOf };
}

/** The saves a turn calls for: what starts it, and what ends it. */
export interface TurnPrompts {
  start: EffectPrompt[];
  end: EffectPrompt[];
}

const NO_PROMPTS: TurnPrompts = { start: [], end: [] };

/**
 * The saves an active combatant owes at the edges of its turn (#911 wave 7): every `prompt_save` effect it holds, from its features,
 * conditions, table rules and what the fight's events put on it. A failure's consequences are told, not applied. The caller names
 * the combatant only while it is that combatant's turn, so nothing shows on anyone else's. A character is rolled with its own
 * save; any other creature with `rollOther`. Results clear whenever the turn moves.
 */
export function useTurnPrompts(input: {
  combatant: () => RunCombatant | null;
  member: () => PartyMember | null;
  /** True on the DM's screen, where a character's fight effects are read off its combatant; false (the default) on a player's own phone. */
  effectsOnCombatant?: boolean;
  /** What the fight knows of a creature that is not a character (`useActionResolution().creatureFor`). */
  creatureFor?: (c: RunCombatant) => D20Extras;
  /** Rolls a prompt for a creature that is not a character: the total, or null when cancelled. */
  rollOther?: (c: RunCombatant, prompt: EffectPrompt) => Promise<number | null>;
  /** Anything that means the turn has moved on, so the results of the last one are dropped. */
  turnKey: () => string;
}) {
  const withRolls = useRollsAtTheRoll();
  const rollOwn = useOwnSaveRoll();
  const { ruleset } = useTableRuleset();
  const toast = useToast();
  const prompts = ref<TurnPrompts>(NO_PROMPTS);
  const results = ref<Record<string, { total: number; passed: boolean }>>({});
  const rolling = ref(false);

  async function read() {
    const c = input.combatant();
    if (c === null) {
      prompts.value = NO_PROMPTS;
      return;
    }
    const member = input.member();
    const of = (creature: D20Creature): TurnPrompts => {
      const subject = d20Subject(creature);
      return { start: effectPrompts(subject, "turn_start", ruleset.value), end: effectPrompts(subject, "turn_end", ruleset.value) };
    };
    // On the DM's screen the fight's effects are on the combatant, as every fight roll reads them. A player's own phone holds
    // them apart from the fight and `rolls.creature()` already merges them, so they are not added a second time there.
    const held = (creature: D20Creature): D20Creature => (input.effectsOnCombatant === true ? withFightEffects({ ...creature, conditions: c.conditions }, c) : creature);
    const next =
      member !== null
        ? await withRolls(member, async (rolls) => of(held(rolls.creature())))
        : of(withFightEffects({ ...(input.creatureFor === undefined ? {} : input.creatureFor(c)), conditions: c.conditions }, c));
    // The turn may have moved on while the character's grants loaded.
    if (input.combatant()?.instance_id === c.instance_id) prompts.value = next;
  }

  watch(
    () => [input.turnKey(), input.combatant()?.fight_effects, input.combatant()?.conditions, input.member()?.id] as const,
    (now, before) => {
      if (before === undefined || now[0] !== before[0]) results.value = {};
      void read().catch((e: unknown) => toast.error(toast.fromError(e, "Couldn't read this turn's saves.")));
    },
    { immediate: true },
  );

  async function roll(prompt: EffectPrompt) {
    const c = input.combatant();
    if (c === null) return;
    rolling.value = true;
    try {
      const member = input.member();
      const total = member !== null ? await rollOwn(member, prompt.ability) : input.rollOther === undefined ? null : await input.rollOther(c, prompt);
      if (total !== null) results.value = { ...results.value, [prompt.key]: { total, passed: total >= prompt.dc } };
    } catch (e) {
      toast.error(toast.fromError(e, "Couldn't roll the save."));
    } finally {
      rolling.value = false;
    }
  }

  return { prompts, results, rolling, roll };
}
