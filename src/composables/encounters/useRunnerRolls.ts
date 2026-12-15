import { ref, type Ref } from "vue";
import type { RunnerCheckResult } from "@/components/encounters/RunnerRollBanner.vue";
import type { CheckMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { landedOn20 } from "@/systems/dnd5e/dice/d20Roll";
import { composeD20, modeLine, type RunnerD20Ask } from "@/composables/encounters/runnerD20";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { D20Creature, D20Extras } from "@/rules/d20";
import type { RunCombatant } from "@/types/encounter.types";
import { parseExpression } from "@/lib/dice/dice";
import type { DieSize, RollResult } from "@/lib/dice/roller";

/** "2d6+3" for a dice string, or "" when it holds nothing rollable. */
export function actionDiceLabel(desc: string): string {
  const parsed = parseExpression(desc);
  if (!parsed || !parsed.terms.length) return "";
  const diceStr = parsed.terms.map((t) => `${t.count}d${t.sides}`).join("+");
  const mod = parsed.modifier;
  return diceStr + (mod > 0 ? `+${mod}` : mod < 0 ? `${mod}` : "");
}

export function hasRollableDice(desc: string): boolean {
  const parsed = parseExpression(desc);
  return !!parsed && parsed.terms.length > 0;
}

export function parsedTermsToCounts(terms: { count: number; sides: number }[]): Partial<Record<DieSize, number>> {
  const counts: Partial<Record<DieSize, number>> = {};
  for (const t of terms) {
    if ([4, 6, 8, 10, 12, 20, 100].includes(t.sides)) {
      const k = t.sides as DieSize;
      counts[k] = (counts[k] ?? 0) + t.count;
    }
  }
  return counts;
}

/**
 * The runner's check, attack and damage rolls, shared by the full sheet (`RunnerEntityDetail`) and the Play
 * turn card, so a roll from either goes through one pipeline: the prompted roll, the chat post and the banner.
 *
 * A d20 the creature rolls (`rollD20`) is asked of the rule engine once (#911 wave 4): the creature's conditions as the fight
 * holds them now, the features it holds (`extras`, for a character; awaited, so a roll never scores on half-loaded grants) and
 * the DM's mode are composed into one answer, and the prompt takes every source undecided. A roll with no creature behind it
 * (a trap's) keeps the DM's mode alone (`rollTrapD20`).
 */
export function useRunnerRolls(opts: {
  senderName: () => string;
  rollMode: Ref<CheckMode>;
  silent: () => boolean;
  /** Who is rolling: their conditions are read from the run store at the moment of the roll. Absent, the roll is judged by the DM's mode alone. */
  combatant?: () => RunCombatant | null;
  /** What the rules know of the roller besides its conditions (a character's features, level, proficiency bonus, scores); resolves once they have loaded. */
  extras?: () => Promise<D20Extras>;
}) {
  const { promptRoll } = usePromptedRoll();
  const { ruleset } = useTableRuleset();
  const store = useEncounterRunStore();
  const lastCheck = ref<RunnerCheckResult | null>(null);

  function show(r: RollResult, label: string, modifier: number, note: string | null, hidden: boolean) {
    const kept = r.breakdown.find((d) => !d.dropped)!;
    const dropped = r.breakdown.find((d) => d.dropped);
    lastCheck.value = {
      total: r.total,
      label,
      modifier,
      d20: kept.val,
      dropped: dropped?.val,
      isCrit: r.isCrit,
      isFumble: r.isFumble,
      note,
      hidden,
    };
  }

  /** A d20 the selected creature rolls. Null when the prompt is cancelled. */
  async function rollD20(ask: RunnerD20Ask): Promise<RollResult | null> {
    const extras = opts.extras === undefined ? {} : await opts.extras();
    const selected = opts.combatant === undefined ? null : opts.combatant();
    const live = selected === null ? null : (store.combatants.find((c) => c.instance_id === selected.instance_id) ?? selected);
    const creature: D20Creature = { ...extras, conditions: live === null ? [] : live.conditions };
    // The mark follows the roll: the switch as it stands now, not as it may stand when the banner is read.
    const hidden = opts.silent();
    const composed = composeD20({ ask, creature, ruleset: ruleset.value, dmMode: opts.rollMode.value });
    const r = await promptRoll({
      counts: { 20: 1 },
      modifier: composed.modifier,
      label: ask.label,
      senderName: opts.senderName(),
      silent: hidden,
      ...composed.prompt,
      ...(composed.critFrom === undefined ? {} : { critFrom: composed.critFrom }),
    });
    if (r) show(r, ask.label, composed.modifier, modeLine(composed.mode, composed.reasons), hidden);
    ask.onResolved?.(r !== null, r?.isCrit, r === null ? undefined : landedOn20(r));
    return r;
  }

  /** A d20 with no creature behind it (a trap's detection, disarm, save or attack): the DM's mode is the only thing that bears on it. */
  async function rollTrapD20(modifier: number, label: string): Promise<RollResult | null> {
    const hidden = opts.silent();
    const r = await promptRoll({
      counts: { 20: 1 },
      modifier,
      label,
      mode: opts.rollMode.value,
      senderName: opts.senderName(),
      silent: hidden,
    });
    if (r) show(r, label, modifier, null, hidden);
    return r;
  }

  async function rollActionDamage(desc: string, actionName: string) {
    const parsed = parseExpression(desc);
    if (!parsed || !parsed.terms.length) return;
    const label = `${actionName} (${actionDiceLabel(desc)})`;
    const hidden = opts.silent();
    const r = await promptRoll({
      counts: parsedTermsToCounts(parsed.terms),
      modifier: parsed.modifier,
      label,
      senderName: opts.senderName(),
      silent: hidden,
    });
    if (!r) return;
    lastCheck.value = { total: r.total, label, modifier: parsed.modifier, d20: r.breakdown[0]?.val ?? r.total, isCrit: false, isFumble: false, hidden };
  }

  /** A PC's damage from the rider panel has already been rolled and posted; the banner just shows it. */
  function onPcDamageRolled(r: RollResult) {
    lastCheck.value = { total: r.total, label: r.label, modifier: r.modifier, d20: r.breakdown[0]?.val ?? r.total, isCrit: false, isFumble: false, hidden: opts.silent() };
  }

  return { lastCheck, rollD20, rollTrapD20, rollActionDamage, onPcDamageRolled };
}
