import { askD20 } from "../systems/dnd5e/engine/resolve.ts";
import { situational } from "../systems/dnd5e/engine/situation.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { d20Subject, type D20Creature } from "./d20.ts";
import type { RulingMode } from "./dmRulings.ts";

/*
 * The DM's preview of a ruling before it is granted (#1437 t11). Apart from `dmRulings.ts` because it asks the engine, and only the
 * ruling panel (loaded on first open) needs it; the rulings themselves are read on every hero row of the dashboard.
 */
const OPPOSITE: Record<RulingMode, RulingMode> = { advantage: "disadvantage", disadvantage: "advantage" };

/**
 * The DM's live line before they grant a ruling: what the character's next ability check would be with it, judged by the engine
 * against what they already have (conditions, features, gear). "With Exhaustion 1's disadvantage, Bram's next check rolls normal."
 * `creature` is the character as a roll sees it (`D20Creature`). A ruling it already holds is left out: one character has one ruling,
 * and a grant replaces it (`grant_roll_ruling`), so the preview judges the new ruling against everything but the one it replaces.
 */
export function rulingPreview(input: { name: string; mode: RulingMode; creature: D20Creature; ruleset: RulesetKey }): string {
  const { name, mode, creature, ruleset } = input;
  const rules = creature.rules?.filter((s) => s.source.kind !== "dm");
  const subject = d20Subject({ ...creature, ...(rules === undefined ? {} : { rules }) });
  const test = { roll: "check" } as const;
  const before = askD20(subject, { ruleset, test });
  const after = askD20(subject, { ruleset, test, situation: [situational("dm-ruling-preview", "DM's ruling", mode, { roll: "any" }, "dm")] });
  const word = (m: string): string => (m === "normal" ? "normal" : `with ${m}`);
  if (before.mode === mode) return `${name} already has ${mode} on checks, so the ruling changes nothing.`;
  if (after.mode === "normal") {
    const against = before.reasons.filter((s) => s.effect.kind === "d20_mode" && s.effect.mode === OPPOSITE[mode]).map((s) => s.source.label);
    const names = [...new Set(against)];
    return names.length === 0
      ? `${name}'s next check rolls normal.`
      : `With ${names.join(" and ")}'s ${OPPOSITE[mode]}, ${name}'s next check rolls normal.`;
  }
  return `${name}'s next check rolls ${word(after.mode)}.`;
}
