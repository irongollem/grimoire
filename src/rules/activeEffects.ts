import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import type { ActiveEffect, ActiveEffectEnds } from "../types/party.types.ts";
import type { Spell } from "../types/spell.types.ts";
import { parsePassive } from "./features/parsePassive.ts";

/**
 * What lasts on a character (#911 wave 10): a spell cast on it, held in `party_members.active_effects` and served to every roll
 * through `rule_effects`. These are the client's questions about it: what a spell puts on somebody, who it goes on without
 * asking, and how each entry says when it ends. Pure; relative imports, edge-importable.
 */

/** The effects on a character; none for a row cached before the column existed. */
export function activeEffectsOf(member: { active_effects?: readonly ActiveEffect[] }): readonly ActiveEffect[] {
  return member.active_effects === undefined ? [] : member.active_effects;
}

/** What a spell puts on its target while it lasts, as the rules read it: an entry that does not parse is left out, never thrown. */
export function whileActiveOf(spell: Pick<Spell, "while_active">): PassiveEffect[] {
  if (spell.while_active === undefined || spell.while_active.length === 0) return [];
  return parsePassive(spell.while_active, []) ?? [];
}

/** Whether casting the spell leaves something on somebody: the question that decides whether "Put it on" is asked at all. */
export function putsSomethingOn(spell: Pick<Spell, "while_active">): boolean {
  return whileActiveOf(spell).length > 0;
}

/** A spell of range Self is on its caster and nobody else: no one is asked. */
export function putsOnCasterOnly(spell: Pick<Spell, "range" | "range_custom">): boolean {
  const range = spell.range_custom === null || spell.range_custom === undefined || spell.range_custom === "" ? spell.range : spell.range_custom;
  return range.trim().toLowerCase() === "self";
}

/** The effects of one entry, as the rules read them. */
export function effectsOfEntry(entry: Pick<ActiveEffect, "effects">): PassiveEffect[] {
  return parsePassive(entry.effects, []) ?? [];
}

const ENDS_TEXT: Record<ActiveEffectEnds, string> = {
  concentration: "Until you stop concentrating",
  short_rest: "Until a rest",
  long_rest: "Until a long rest",
  dismissed: "Until ended",
  next_roll: "Until their next d20 roll",
};

/** When it ends, in the words of a tooltip. */
export function endsText(ends: ActiveEffectEnds, source?: ActiveEffect["source"]): string {
  // A DM's ruling has no clock and is not the player's to end: it stays until the DM takes it back.
  if (source === "dm" && ends === "dismissed") return "Until the DM removes it";
  return ENDS_TEXT[ends];
}

/**
 * The first thing wrong with what a spell does while it lasts, worded for its author, or null when it all reads. The effects are the
 * engine's own, so they go through the strict parser the app reads them back with (an effect with a blank field would be left out on
 * read, and the DM would never see why the spell does nothing): checked before the spell is saved, as a rule's levels are.
 */
export function whileActiveError(effects: readonly PassiveEffect[]): string | null {
  if (effects.length === 0) return null;
  const errors: string[] = [];
  parsePassive(effects, errors, "while it lasts");
  return errors.length > 0 ? `What the spell does while it lasts has an effect that is not finished: ${errors[0]}.` : null;
}
