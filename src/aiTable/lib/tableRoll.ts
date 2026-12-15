import { SKILLS } from "@/types/party.types";
import type { SaveKey } from "@/types/party.types";
import { parseBonusDice } from "@/lib/dice/bonusDice";
import { decideMode } from "@/systems/dnd5e/dice/rollMode";
import type { D20Extras } from "@/rules/d20";
import type { RollAnswer, RollAsk, RollMode, Rolled } from "./soloTypes";

const ABILITIES: readonly SaveKey[] = ["str", "dex", "con", "int", "wis", "cha"];
const MODES: readonly RollMode[] = ["normal", "advantage", "disadvantage"];
const MAX_LABEL = 80;
/** A flat bonus the page will send or believe: generous for magic and expertise, never an absurd number. */
export const MIN_BONUS = -20;
export const MAX_BONUS = 40;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A d20 face: a whole number from 1 to 20. */
export function isFace(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 20;
}

function isBonus(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_BONUS && value <= MAX_BONUS;
}

function parseLabel(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" && value.length <= MAX_LABEL ? value : null;
}

/**
 * A request to roll, as the stream and the stored sitting both carry it, or null when it is not one. Only what the
 * card needs is kept: a stored sitting also holds the number to beat, and that must never reach the page.
 */
export function parseRollAsk(raw: unknown): RollAsk | null {
  if (!isRecord(raw)) return null;
  const label = parseLabel(raw.label);
  if (label === null) return null;
  if (raw.kind !== "check" && raw.kind !== "save") return null;
  const ability = ABILITIES.find((a) => a === raw.ability);
  if (ability === undefined) return null;
  if (raw.skill === null) return { label, kind: raw.kind, ability, skill: null };
  const skill = SKILLS.find((s) => s.key === raw.skill);
  // A save is never made with a skill; a skill the character sheet does not know cannot be scored.
  if (skill === undefined || raw.kind === "save") return null;
  return { label, kind: raw.kind, ability, skill: skill.key };
}

/** The die a total uses: the face kept, raised to the floor where an effect gives one (Reliable Talent). The face itself stays as rolled. */
export function countedDie(kept: number, floor: number | null | undefined): number {
  return floor === null || floor === undefined ? kept : Math.max(kept, floor);
}

/** The total of a roll answer: the die it keeps (the higher with advantage, the lower with disadvantage), raised to its floor, plus the bonus. */
export function answerTotal(answer: RollAnswer): number {
  const kept = answer.mode === "disadvantage" ? Math.min(...answer.faces) : Math.max(...answer.faces);
  return countedDie(kept, answer.floor) + answer.bonus;
}

/** A roll as the server worked it out, or null when its arithmetic does not hold. */
export function parseRolled(raw: unknown): Rolled | null {
  if (!isRecord(raw)) return null;
  const label = parseLabel(raw.label);
  const { faces, kept, bonus, total, mode, atTable, floor } = raw;
  if (label === null || !Array.isArray(faces) || faces.length < 1 || faces.length > 2 || !faces.every(isFace)) return null;
  const knownMode = MODES.find((m) => m === mode);
  if (knownMode === undefined || typeof atTable !== "boolean") return null;
  if (knownMode === "normal" && faces.length !== 1) return null;
  if (floor !== undefined && !isFace(floor)) return null;
  if (!isFace(kept) || !faces.includes(kept) || !isBonus(bonus) || total !== countedDie(kept, floor) + bonus) return null;
  return { label, faces: [...faces], kept, bonus, total, mode: knownMode, atTable, ...(floor === undefined ? {} : { floor }) };
}

/**
 * The one mode a roll is made in, from the player's own pick and every source the sheet found (a condition, a feature, an
 * offer they ticked), decided once: any advantage with any disadvantage is a straight roll, however many of each (PHB 2014
 * "Advantage and Disadvantage").
 */
export function effectiveMode(chosen: RollMode, modes: readonly RollMode[]): RollMode {
  return decideMode([chosen, ...modes]);
}

/**
 * What a roll's bonus dice (Bless "1d4", Bane "-1d4") come to once the page has rolled them, or null when a term cannot
 * be rolled. The server scores a roll as `kept + bonus`, so a rolled bonus die travels as part of the flat bonus.
 */
export function rollBonusDice(terms: readonly string[], rollDie: (sides: number) => number): number | null {
  const parsed = parseBonusDice(terms);
  if (parsed.unreadable.length > 0) return null;
  return parsed.dice.reduce((sum, die) => sum + die.sign * rollDie(die.sides), parsed.flat);
}

/** How many faces rolled on screen make this mode: two dice for advantage or disadvantage, otherwise one. */
export function facesToRoll(mode: RollMode): 1 | 2 {
  return mode === "normal" ? 1 : 2;
}

export type RollChoice = { source: "screen"; faces: readonly number[] } | { source: "table"; face: number };

/**
 * The `roll` a turn carries. On screen the faces are the ones rolled (two for advantage or disadvantage); at the
 * table the player types the one face they keep. Null when it is not a roll the server would accept.
 */
export function rollBody(choice: RollChoice, mode: RollMode, bonus: number, floor: number | null = null): RollAnswer | null {
  if (!isBonus(bonus) || (floor !== null && !isFace(floor))) return null;
  const raised = floor === null ? {} : { floor };
  if (choice.source === "table") {
    return isFace(choice.face) ? { faces: [choice.face], mode, bonus, atTable: true, ...raised } : null;
  }
  if (choice.faces.length !== facesToRoll(mode) || !choice.faces.every(isFace)) return null;
  return { faces: [...choice.faces], mode, bonus, atTable: false, ...raised };
}

export interface RollLine {
  total: string;
  title: string;
  detail: string;
}

/** The three texts of a roll in the story: the total, who rolled what, and the dice behind it. */
export function rollLine(rolled: Rolled, who: string): RollLine {
  const raised = rolled.floor !== undefined && rolled.floor > rolled.kept ? `, counted as ${rolled.floor}` : "";
  const dice = `d20 (${rolled.faces.join(", ")}${raised})`;
  const bonus = rolled.bonus > 0 ? ` + ${rolled.bonus}` : rolled.bonus < 0 ? ` - ${-rolled.bonus}` : "";
  const keep = rolled.faces.length === 2 ? (rolled.mode === "advantage" ? ", the higher" : rolled.mode === "disadvantage" ? ", the lower" : "") : "";
  return {
    total: String(rolled.total),
    title: `${who} rolled ${rolled.label}`,
    detail: `${dice}${bonus}${keep}${rolled.atTable ? " · rolled at the table" : ""}`,
  };
}

/**
 * The extras a roll is scored with once its card has claimed: a DM's next-roll ruling stays only if the card won its claim
 * (`won` holds the effect ids), so the engine composes the roll the card decided. Persistent sources are untouched.
 */
export function claimedExtras(extras: D20Extras, won: readonly string[]): D20Extras {
  if (extras.rules === undefined) return extras;
  return { ...extras, rules: extras.rules.filter((s) => s.source.once === undefined || won.includes(s.source.once.effect)) };
}
