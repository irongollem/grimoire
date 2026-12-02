import type { GrantedFeature } from "@/rules/features/characterFeatures";
import { isClassGrant, storedPicks } from "@/rules/features/characterFeatures";
import { choicesDue, type DueChoice } from "@/rules/features/levelUpChoices";
import type { ChoicePick, OptionSet } from "@/rules/features/mechanics.types";

/**
 * A class choice the character is owed at its current level and has not (fully) made (#1391). Characters made before a choice
 * existed in the catalogue, or created above the level that asks it, never met the level-up that would have asked.
 */
export interface ChoiceGap {
  /** What is still owed: `picks` is the shortfall, `existing` what is stored under the key. */
  due: DueChoice;
  className: string;
  classLevel: number;
}

/**
 * The option sets whose whole pick is one list of names under `class_choices[key]`, with no side effect elsewhere on the
 * sheet. The rest (spells, skills and expertise, a feat's ability increase, Weapon Mastery's own column, Wild Shape forms,
 * and the sets that have a learning surface of their own) are not offered from the Features tab.
 */
const STORED_ONLY_SETS: readonly OptionSet[] = ["fighting_style", "pact_boon", "favored_enemy", "favored_terrain"];

export function isStoredOnlyPick(pick: ChoicePick): boolean {
  if (pick.kind === "custom") return true;
  return pick.kind === "option" && STORED_ONLY_SETS.includes(pick.set);
}

/**
 * What each class owes the character right now, by the feature that asks (`featureId`), counted by the level-up wizard's own
 * `choicesDue` over the whole span 0 to the current class level. Picks already stored are taken off, and one stored list shared
 * by two classes' features (a Fighter/Paladin's Fighting Style) pays them in order.
 */
export function choiceGaps(granted: readonly GrantedFeature[], classChoices: Record<string, unknown>): Map<string, ChoiceGap[]> {
  const out = new Map<string, ChoiceGap[]>();
  const levels = new Map<string, number>();
  for (const g of granted) if (isClassGrant(g.grant)) levels.set(g.grant.className, g.grant.classLevel);
  const unspent = new Map<string, number>();
  for (const [className, classLevel] of levels) {
    const due = choicesDue({
      granted: granted.filter((g) => isClassGrant(g.grant) && g.grant.className === className),
      className,
      fromLevel: 0,
      toLevel: classLevel,
      characterLevelAfter: classLevel,
      classChoices,
    });
    for (const entry of due) {
      if (!isStoredOnlyPick(entry.choice.pick)) continue;
      const key = entry.choice.key;
      const left = unspent.get(key);
      const stored = left !== undefined ? left : storedPicks(classChoices, key).length;
      const owed = Math.max(0, entry.picks - stored);
      unspent.set(key, Math.max(0, stored - entry.picks));
      if (owed === 0) continue;
      const gap: ChoiceGap = { due: { ...entry, picks: owed, replaceAllowed: false, existing: storedPicks(classChoices, key) }, className, classLevel };
      out.set(entry.featureId, [...(out.get(entry.featureId) ?? []), gap]);
    }
  }
  return out;
}
