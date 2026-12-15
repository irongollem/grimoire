import { d20Subject, type D20Creature } from "@/rules/d20";
import { collectEffects } from "@/systems/dnd5e/engine/collect";
import { holds } from "@/systems/dnd5e/engine/compose";
import type { D20Test } from "@/systems/dnd5e/engine/effects.types";
import type { AppliedCondition } from "@/types/condition.types";
import type { RulesetKey } from "@/types/ruleset.types";

/** The kinds of d20 roll a condition can impose disadvantage on. */
export type DisadvantageTarget = "attack rolls" | "ability checks" | "saving throws" | "Dexterity saving throws";

const TARGET_ORDER: readonly DisadvantageTarget[] = [
  "attack rolls",
  "ability checks",
  "saving throws",
  "Dexterity saving throws",
];

/** The kinds of roll a plain `d20_mode` test covers, as the note words them; null for a test narrower than a kind (a skill, a delivery). */
function targetsOf(test: D20Test): DisadvantageTarget[] | null {
  switch (test.roll) {
    case "any":
      return ["attack rolls", "ability checks", "saving throws"];
    case "attack":
      return test.delivery === undefined && test.with === undefined && test.weapon === undefined && test.within_five_feet === undefined ? ["attack rolls"] : null;
    case "check":
      return test.abilities === undefined && test.skills === undefined && test.unproficient_only === undefined && test.skill_only === undefined ? ["ability checks"] : null;
    case "save":
      if (test.against !== undefined) return null;
      if (test.abilities === undefined) return ["saving throws"];
      return test.abilities.length === 1 && test.abilities[0] === "dex" ? ["Dexterity saving throws"] : null;
    default:
      return null;
  }
}

/**
 * What imposes disadvantage on the creature's own rolls, with what each affects: read off the engine's effects (the
 * conditions' table and the features the creature holds), so a feature that imposes disadvantage is named beside the
 * conditions. An effect narrower than a kind of roll ("Perception checks", "melee attacks") is left out, as are the ones
 * that point at the creature's attackers and the ones that grant advantage.
 */
function sources(creature: D20Creature, ruleset: RulesetKey): { name: string; targets: Set<DisadvantageTarget> }[] {
  const subject = d20Subject(creature);
  const out = new Map<string, Set<DisadvantageTarget>>();
  for (const { effect, source } of collectEffects(subject, { ruleset })) {
    if (effect.kind !== "d20_mode" || effect.mode !== "disadvantage" || effect.side === "against" || !holds(effect.when, subject, ruleset)) continue;
    // A DM's ruling has its own sentence (`rulingNote`), and the control counts it from the rulings it is given (#1437 t11).
    if (source.kind === "dm") continue;
    const targets = targetsOf(effect.test);
    if (targets === null) continue;
    const set = out.get(source.label) ?? new Set<DisadvantageTarget>();
    for (const t of targets) set.add(t);
    out.set(source.label, set);
  }
  // 2014 Exhaustion is a table of disadvantages; 2024 uses a flat penalty instead (no effect of the kind here). Named last.
  const named = [...out].map(([name, targets]) => ({ name, targets }));
  return [...named.filter((n) => !n.name.startsWith("Exhaustion")), ...named.filter((n) => n.name.startsWith("Exhaustion"))];
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * The plain sentence saying why a roll starts at disadvantage, limited to the
 * kinds of roll the surface shows ("Poisoned: disadvantage on attack rolls and
 * ability checks."). Conditions (and, when given, features) with the same effect share a sentence. Empty
 * when nothing imposes disadvantage on those rolls.
 */
export function disadvantageNote(
  creature: D20Creature | readonly AppliedCondition[],
  ruleset: RulesetKey,
  shown: readonly DisadvantageTarget[],
): string {
  const groups = new Map<string, { names: string[]; targets: DisadvantageTarget[] }>();
  for (const { name, targets } of sources("conditions" in creature ? creature : { conditions: creature }, ruleset)) {
    const relevant = TARGET_ORDER.filter((t) => targets.has(t) && shown.includes(t));
    if (relevant.length === 0) continue;
    const key = relevant.join("|");
    const group = groups.get(key) ?? { names: [], targets: relevant };
    group.names.push(name);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => `${joinWords(g.names)}: disadvantage on ${joinWords(g.targets)}.`)
    .join(" ");
}

/**
 * Whether anything imposes disadvantage on the kinds of roll shown (the same sources `disadvantageNote` words), so the
 * "Roll with" row can tell whether an advantage (the player's pick or a DM's ruling) meets one.
 */
export function imposesDisadvantage(
  creature: D20Creature | readonly AppliedCondition[],
  ruleset: RulesetKey,
  shown: readonly DisadvantageTarget[],
): boolean {
  return sources("conditions" in creature ? creature : { conditions: creature }, ruleset).some(({ targets }) => shown.some((t) => targets.has(t)));
}

/** Whether these modes cancel out (PHB 2014 "Advantage and Disadvantage"): any advantage with any disadvantage, however many of either. */
export function modesCancelOut(modes: readonly (string | null | undefined)[]): boolean {
  return modes.includes("advantage") && modes.includes("disadvantage");
}
