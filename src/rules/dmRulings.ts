import type { ActiveEffect, ActiveEffectEnds } from "../types/party.types.ts";
import { effectsOfEntry } from "./activeEffects.ts";

/**
 * What a DM has ruled on a character (#1437 t11): advantage or disadvantage on their next d20 roll, or until the DM takes it back.
 * It is an `active_effects` entry with `source: "dm"`, served to every roll through `rule_effects`; these are the client's questions
 * about it. Pure; relative imports, edge-importable. The DM's preview before a grant is `dmRulingPreview.ts`: it asks the engine, and
 * these are read on every hero row of the dashboard, so they stay small.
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
