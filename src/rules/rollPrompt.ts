import type { RollMode } from "../systems/dnd5e/dice/rollMode.ts";
import type { RollModeKey, RollOffer } from "../lib/dice/diceRules.ts";
import { sourceKey, sumAmounts } from "../systems/dnd5e/engine/compose.ts";
import type { D20Test, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import { reasonLines } from "../systems/dnd5e/engine/reasons.ts";
import type { D20Answer } from "../systems/dnd5e/engine/resolve.ts";
import { d20Subject, type D20Creature } from "./d20.ts";

/** What a roll's caller spreads into `promptRoll`, beside its own counts, label and modifier. */
export interface RollPromptArgs {
  modes: RollMode[];
  reasons: string[];
  /** The lines among `reasons` that decided the d20's mode, worded as the card shows them ("Disadvantage: Exhaustion 1"). The one-shots' lines are not here: the roll adds the ones it wins. */
  modeReasons: string[];
  /** Sources that count only if their claim succeeds (a DM's ruling for the next roll): not in `modes` or `reasons`, the roll adds them once it holds the claim. */
  oneShots: { mode: RollModeKey; reason: string; claim: { member: string; effect: string } }[];
  offers: RollOffer[];
  bonusDice: string[];
  floor: number | null;
}

const listed = (words: readonly string[]): string =>
  words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;

/** The part of the filter the roll could not answer, as the player reads it: "against frightened". Empty when none reads well. */
function waitsOn(test: D20Test): string {
  if (test.roll === "save" && test.against !== undefined) return ` against ${listed(test.against)}`;
  if (test.roll === "check" && test.skills !== undefined) return ` on ${listed(test.skills.map((s) => s.replace(/_/g, " ")))}`;
  if (test.roll !== "attack") return "";
  const parts: string[] = [];
  if (test.delivery !== undefined) parts.push(test.delivery);
  if (test.with !== undefined) parts.push(test.with);
  const attack = parts.length > 0 ? ` on a ${parts.join(" ")} attack` : "";
  const distance = test.within_five_feet === undefined ? "" : test.within_five_feet ? " within 5 ft" : " beyond 5 ft";
  return attack + distance;
}

function offerOf(s: Sourced, creature: D20Creature): RollOffer | null {
  const { effect, source } = s;
  const who = effect.side === "against" ? `target ${source.label}` : source.label;
  const id = sourceKey(s);
  if (effect.kind === "d20_mode") return { id, label: `${who}: ${effect.mode}${waitsOn(effect.test)}`, mode: effect.mode };
  if (effect.kind === "d20_floor") return { id, label: `${who}: at least ${effect.min_die}${waitsOn(effect.test)}`, floor: effect.min_die };
  if (effect.kind !== "d20_bonus") return null;
  const flat = sumAmounts(effect.add, d20Subject(creature), source);
  const parts: string[] = [];
  if (flat !== 0) parts.push(flat > 0 ? `+${flat}` : `${flat}`);
  if (effect.dice !== undefined) parts.push(effect.dice.startsWith("-") ? effect.dice : `+${effect.dice}`);
  if (parts.length === 0) return null;
  return {
    id,
    label: `${who}: ${parts.join(" ")}${waitsOn(effect.test)}`,
    ...(flat === 0 ? {} : { modifier: flat }),
    ...(effect.dice === undefined ? {} : { dice: effect.dice }),
  };
}

/**
 * An engine answer as the roll prompt takes it (#911 wave 4). Every advantage and disadvantage goes in undecided, so the
 * player's pick and the offers they tick join the one composition instead of being folded into a mode that was already
 * decided. The answer's `bonus` is not here: it belongs in the caller's `modifier`. Nor is `ownRoll`: an answer can be anyone's (a
 * monster's in the DM's runner, which brings the DM's own mode), so only the character's own roll builder (`rolls.args`) says the
 * roll is theirs and takes the player's pick.
 */
export function rollPromptArgs(answer: D20Answer, creature: D20Creature): RollPromptArgs {
  const persistent = answer.reasons.filter((s) => s.source.once === undefined);
  const oneShots = answer.reasons.flatMap((s) =>
    s.source.once !== undefined && s.effect.kind === "d20_mode" ? [{ mode: s.effect.mode, reason: reasonLines([s]).join(" "), claim: s.source.once }] : [],
  );
  return {
    modes: persistent.flatMap((s) => (s.effect.kind === "d20_mode" ? [s.effect.mode] : [])),
    reasons: reasonLines(persistent),
    modeReasons: reasonLines(persistent.filter((s) => s.effect.kind === "d20_mode")),
    oneShots,
    offers: answer.offers.flatMap((s) => offerOf(s, creature) ?? []),
    bonusDice: answer.dice,
    floor: answer.floor,
  };
}
