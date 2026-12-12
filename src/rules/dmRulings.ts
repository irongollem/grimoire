import { askD20 } from "../systems/dnd5e/engine/resolve.ts";
import { situational } from "../systems/dnd5e/engine/situation.ts";
import type { ActiveEffect, ActiveEffectEnds } from "../types/party.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { effectsOfEntry } from "./activeEffects.ts";
import { d20Subject, type D20Creature } from "./d20.ts";

/**
 * What a DM has ruled on a character (#1437 t11): advantage or disadvantage on their next d20 roll, or until the DM takes it back.
 * It is an `active_effects` entry with `source: "dm"`, served to every roll through `rule_effects`; these are the client's questions
 * about it. Pure; relative imports, edge-importable.
 */
export type RulingMode = "advantage" | "disadvantage";

export interface DmRuling {
  id: string;
  mode: RulingMode;
  ends: ActiveEffectEnds;
  reason: string | null;
}

/** The member's DM rulings, as the DM and the player read them. An entry whose effect does not read as a mode is left out, never thrown. */
export function dmRulingsOf(member: { active_effects?: readonly ActiveEffect[] | null }): DmRuling[] {
  const out: DmRuling[] = [];
  for (const entry of member.active_effects ?? []) {
    if (entry.source !== "dm") continue;
    const effect = effectsOfEntry(entry).find((e) => e.kind === "d20_mode");
    if (effect === undefined || effect.kind !== "d20_mode") continue;
    out.push({ id: entry.id, mode: effect.mode, ends: entry.ends, reason: entry.reason === undefined || entry.reason === null || entry.reason.trim() === "" ? null : entry.reason.trim() });
  }
  return out;
}

/** What the player is told: "Your DM gave you advantage on your next roll (High ground on the cart)." */
export function rulingNote(ruling: Pick<DmRuling, "mode" | "ends" | "reason">): string {
  const when = ruling.ends === "next_roll" ? "on your next roll" : "until they remove it";
  const why = ruling.reason === null ? "" : ` (${ruling.reason})`;
  return `Your DM gave you ${ruling.mode} ${when}${why}.`;
}

/** The chip on the character's row: "Advantage · next roll", or "Disadvantage · until removed". */
export function rulingChipLabel(ruling: Pick<DmRuling, "mode" | "ends">): string {
  const word = ruling.mode === "advantage" ? "Advantage" : "Disadvantage";
  return `${word} · ${ruling.ends === "next_roll" ? "next roll" : "until removed"}`;
}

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
