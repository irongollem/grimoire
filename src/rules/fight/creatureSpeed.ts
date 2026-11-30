// What a creature's speeds come to: the base it was printed or built with, then whatever the rule engine finds on it (a feature's
// "fly speed equal to your walking speed", a worn armor's penalty below the Strength it asks, a condition that stops it). Pure
// and edge-importable (relative `.ts` imports only), shaped like `creatureDefenses`: the creature in, values plus reasons out.
import { MOVEMENTS, type Movement, type Sourced } from "../../systems/dnd5e/engine/effects.types.ts";
import { resolveSpeed } from "../../systems/dnd5e/engine/resolve.ts";
import type { SpeciesSpeed } from "../../types/species.types.ts";
import type { RulesetKey } from "../../types/ruleset.types.ts";
import { parseSpeed } from "../../lib/movement.ts";
import { d20Subject, type D20Creature } from "../d20.ts";

export type BaseSpeeds = Partial<Record<Movement, number>>;

export interface CreatureSpeeds {
  /** Walking is always present (0 when stopped); another movement only when it has a base or something gives it, and is above 0 or has a base. */
  speeds: BaseSpeeds & { walk: number };
  /** Every effect that moved each speed. */
  reasons: Partial<Record<Movement, Sourced[]>>;
}

/** The speeds of `creature`, starting from `base` (a stat block's, or a character's walk plus its species'). */
export function creatureSpeeds(input: { base: BaseSpeeds; creature: D20Creature; ruleset: RulesetKey }): CreatureSpeeds {
  const { base, creature, ruleset } = input;
  const subject = { ...d20Subject(creature), speeds: base };
  const speeds: BaseSpeeds & { walk: number } = { walk: 0 };
  const reasons: Partial<Record<Movement, Sourced[]>> = {};
  for (const movement of MOVEMENTS) {
    const answer = resolveSpeed(subject, { ruleset, movement });
    // A bonus to every speed raises the speeds a creature has; only an effect about this movement itself gives it a new one.
    const given = base[movement] !== undefined || answer.reasons.some(({ effect }) => effect.kind === "speed" && effect.mode === movement);
    if (movement !== "walk" && (!given || (base[movement] === undefined && answer.value === 0))) continue;
    speeds[movement] = answer.value;
    reasons[movement] = answer.reasons;
  }
  return { speeds, reasons };
}

/** The base speeds a stat block's speed text prints; hover is a fly speed. Null or absent text prints none. */
export function baseSpeedsOfText(text: string | null | undefined): BaseSpeeds {
  const out: BaseSpeeds = {};
  for (const { mode, value } of parseSpeed(text)) {
    if (value === "") continue;
    const movement: Movement = mode === "hover" ? "fly" : mode;
    out[movement] = Number(value);
  }
  return out;
}

/** `baseSpeedsOfText`, or null when the text says no speed at all: a base nothing names is unknown, not 0. */
export function printedSpeeds(text: string | null | undefined): BaseSpeeds | null {
  const base = baseSpeedsOfText(text);
  return Object.keys(base).length === 0 ? null : base;
}

/** The part of a species a character's speeds read: its speed and its subrace's. Structural, so a library row and a custom one both fit. */
export type OriginSpeeds = { speed: SpeciesSpeed | null; subrace: { speed: SpeciesSpeed | null } | null };

/** A member's base speeds: the walk is the member's own, every other movement the species' with the subrace's over it. */
export function memberBaseSpeeds(walk: number, origin: OriginSpeeds | null): BaseSpeeds {
  const out: BaseSpeeds = {};
  if (origin !== null) {
    for (const speed of [origin.speed, origin.subrace === null ? null : origin.subrace.speed]) {
      if (speed === null) continue;
      for (const movement of MOVEMENTS) {
        const feet = speed[movement];
        if (movement !== "walk" && feet !== undefined) out[movement] = feet;
      }
    }
  }
  out.walk = walk;
  return out;
}

/**
 * A character's speeds on a sheet or a tracker. `form` is the Wild Shape form it wears (null when it wears none): its block's
 * speed text is then the base, never the character's own, and null comes back while that text is not known. `creature` is
 * what `rolls.creature()` gives (conditions, features, gear left out while shaped).
 */
export function characterSpeeds(input: {
  member: { speed: number; origin_grants: { species: OriginSpeeds | null } };
  form: { speed: string | null | undefined } | null;
  creature: D20Creature;
  ruleset: RulesetKey;
}): CreatureSpeeds | null {
  const { member, form, creature, ruleset } = input;
  const base = form === null ? memberBaseSpeeds(member.speed, member.origin_grants.species) : printedSpeeds(form.speed);
  return base === null ? null : creatureSpeeds({ base, creature, ruleset });
}

/** A character's speeds as a printed sheet states them: its own build (never a Wild Shape form), with the features and gear it holds and no conditions, since paper does not change when one lands. */
export function sheetSpeeds(input: {
  member: { speed: number; origin_grants: { species: OriginSpeeds | null } };
  creature: Omit<D20Creature, "conditions">;
  ruleset: RulesetKey;
}): CreatureSpeeds {
  return creatureSpeeds({ base: memberBaseSpeeds(input.member.speed, input.member.origin_grants.species), creature: { ...input.creature, conditions: [] }, ruleset: input.ruleset });
}

/** What moved a speed, for a title: "Fast Movement, Plate". Every movement's reasons, each source once, in the engine's own order. */
export function speedReasonText(reasons: CreatureSpeeds["reasons"]): string {
  const labels: string[] = [];
  for (const movement of MOVEMENTS) {
    for (const { source } of reasons[movement] ?? []) if (!labels.includes(source.label)) labels.push(source.label);
  }
  return labels.join(", ");
}

export interface SpeedLine {
  /** The walking speed in feet, or null when nothing says. */
  walkFeet: number | null;
  /** The walking speed alone, "40 ft", or a dash when nothing says. */
  walk: string;
  /** Every other movement, "fly 60 ft, swim 30 ft", or null when there is none. */
  others: string | null;
  /** All of it, "40 ft, fly 60 ft". */
  text: string;
  /** Why it is what it is ("Fast Movement, Plate"), or null when nothing moved it. */
  title: string | null;
  /** A tooltip for a tile that prints only the walk: all of it, then the reasons, "40 ft, fly 60 ft (Fast Movement)". */
  tip: string;
}

/** A speed as a screen prints it: the walk for a tile with room for one number, `others` for a line beneath it, `title` for the reasons. */
export function speedLine(speeds: CreatureSpeeds | null): SpeedLine {
  if (speeds === null) return { walkFeet: null, walk: "\u2014", others: null, text: "\u2014", title: null, tip: "\u2014" };
  const others = otherMovements(speeds.speeds);
  const why = speedReasonText(speeds.reasons);
  const text = speedText(speeds.speeds);
  return {
    walkFeet: speeds.speeds.walk,
    walk: speedText({ walk: speeds.speeds.walk }),
    others: others.length === 0 ? null : others.join(", "),
    text,
    title: why === "" ? null : why,
    tip: why === "" ? text : `${text} (${why})`,
  };
}

const WORDS: Record<Movement, string> = { walk: "", fly: "fly ", swim: "swim ", climb: "climb ", burrow: "burrow " };

function otherMovements(speeds: BaseSpeeds): string[] {
  const parts: string[] = [];
  for (const movement of MOVEMENTS) {
    const feet = speeds[movement];
    if (movement !== "walk" && feet !== undefined) parts.push(`${WORDS[movement]}${feet} ft`);
  }
  return parts;
}

/** "40 ft, fly 60 ft, swim 30 ft": walk first, even when 0, then the rest in a fixed order. */
export function speedText(speeds: BaseSpeeds): string {
  return [`${speeds.walk === undefined ? 0 : speeds.walk} ft`, ...otherMovements(speeds)].join(", ");
}
