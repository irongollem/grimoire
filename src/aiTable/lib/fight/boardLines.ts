import type { ResolvedAction, TurnTaken } from "@/rules/fight/fightState";
import type { ReactionAnswer, ReactionOffer } from "@/rules/fight/reactionOffer";

export type BoardLine =
  | { kind: "margin"; text: string; tone?: "harm" | "end" }
  | { kind: "roll"; die: number; label: string; detail: string; critical: boolean };

export interface CreatureTurnInput {
  turn: TurnTaken;
  outcomes: readonly ResolvedAction[];
  nameOf: (instanceId: string) => string;
  feetMoved: number;
  playedInstanceId: string;
  playedHp: { hp: number; maxHp: number } | null;
}

type Attack = Extract<ResolvedAction, { kind: "attack" }>;

function damageText(a: Attack): string {
  const parts = a.damage
    .filter((d) => d.applied > 0)
    .map((d) => (d.type === null ? `${d.applied}` : `${d.applied} ${d.type}`));
  if (parts.length === 0) return "no damage";
  return parts.join(" and ");
}

function bonusText(natural: number, total: number): string {
  const bonus = total - natural;
  if (bonus === 0) return `d20 (${natural})`;
  return bonus > 0 ? `d20 (${natural}) + ${bonus}` : `d20 (${natural}) - ${Math.abs(bonus)}`;
}

/**
 * The attacks among what was resolved, as story lines: the roll, and the played character's hit points when they were
 * hit. An attack by anyone but `turnOf` (null when it is nobody's turn to attack: a walk that provoked) is an
 * opportunity attack, and says whose it was.
 */
export function linesOfAttacks(
  outcomes: readonly ResolvedAction[],
  input: { nameOf: (instanceId: string) => string; playedInstanceId: string; playedHp: { hp: number; maxHp: number } | null; turnOf: string | null },
): BoardLine[] {
  const { nameOf, playedInstanceId, playedHp, turnOf } = input;
  const lines: BoardLine[] = [];
  for (const o of outcomes) {
    if (o.kind !== "attack") continue;
    const target = nameOf(o.targetId);
    const result = !o.hit ? "a miss" : o.critical ? `a critical hit, ${damageText(o)}` : `a hit, ${damageText(o)}`;
    const what = o.attackerId === turnOf ? o.action : `${nameOf(o.attackerId)}'s opportunity attack (${o.action})`;
    lines.push({
      kind: "roll",
      die: o.total,
      label: `${what} against ${target}: ${result}`,
      // Rolled twice and one kept: said, so a Dodge or a hiding place is seen to have counted.
      detail: o.mode === "normal" ? bonusText(o.natural, o.total) : `${bonusText(o.natural, o.total)}, with ${o.mode}`,
      critical: o.critical,
    });
    if (o.hit && o.targetId === playedInstanceId && playedHp !== null) {
      lines.push({
        kind: "margin",
        tone: "harm",
        text: `${target} is at ${playedHp.hp} of ${playedHp.maxHp} hit points`,
      });
    }
  }
  return lines;
}

/**
 * One creature's turn as story lines. It never names a target's armour class or anyone's hit points
 * except the played character's own, and only when they were hit.
 */
export function linesOfCreatureTurn(input: CreatureTurnInput): BoardLine[] {
  const { turn, outcomes, nameOf, feetMoved, playedInstanceId, playedHp } = input;
  const name = nameOf(turn.instanceId);
  const lines: BoardLine[] = [];
  // A downed ally's turn is a death save, worded like the played character's own (SoloFightBoard `onDeathSave`).
  if (turn.deathSave !== undefined) {
    const { d20, label, status } = turn.deathSave;
    lines.push({ kind: "roll", die: d20, label: `${name}'s death save: ${label}`, detail: `d20 (${d20})`, critical: d20 === 20 });
    if (status === "dead") lines.push({ kind: "margin", text: `${name} dies`, tone: "end" });
    else if (status === "stable") lines.push({ kind: "margin", text: `${name} is stable, and out of the fight`, tone: "end" });
    else if (status === "up") lines.push({ kind: "margin", text: `${name} is back on their feet at 1 hit point` });
    return lines;
  }
  if (feetMoved > 0) lines.push({ kind: "margin", text: `${name} moves ${feetMoved} feet` });
  // A blow struck by someone else during this turn is an opportunity attack on the creature as it walks away.
  lines.push(...linesOfAttacks(outcomes, { nameOf, playedInstanceId, playedHp, turnOf: turn.instanceId }));
  // A Hide or a Search the server ruled on says what it did ("The kobold hides", "... finds Tam"), so the player reads it.
  if (turn.outcome !== undefined) lines.push({ kind: "margin", text: turn.outcome });
  if (turn.leftTheMap === true) lines.push({ kind: "margin", text: `${name} flees the fight` });
  if (lines.length === 0) lines.push({ kind: "margin", text: `${name} holds its ground` });
  return lines;
}

/**
 * What the person's choice at a Reaction card says in the margin, before the turn's own lines. A cast says so; a pass says
 * nothing extra, because the turn's own lines already show the hit that landed or the spell that was cast.
 */
export function linesOfReaction(offer: ReactionOffer, answer: ReactionAnswer, nameOf: (instanceId: string) => string): BoardLine[] {
  if (answer === "pass") return [];
  const who = nameOf(offer.reactorId);
  if (offer.kind === "shield") return [{ kind: "margin", text: `${who} casts ${offer.spell}: armour class ${offer.shieldedArmorClass}` }];
  return [{ kind: "margin", text: `${who} casts ${offer.counterSpell} at ${nameOf(offer.casterId)}'s ${offer.spell}` }];
}

const ABILITY_NAME: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

/**
 * What the server's settling of an optional rule's card (Massive Damage, Morale, Lingering Injuries) says in the margin, one line a creature:
 * the save and its total against the DC, and when it failed the mark it left ("System Shock: ..."). The card's label already names the creature.
 * A card with no save landed on everyone it names, so it says the mark alone (#1393).
 */
export function linesOfRuleEvent(done: Extract<ResolvedAction, { kind: "rule_event" }>): BoardLine[] {
  if (done.ability === null || done.dc === null) return [{ kind: "margin", text: `${done.label}. ${done.note}`, tone: "harm" }];
  const ability = ABILITY_NAME[done.ability] ?? done.ability;
  const against = done.dc;
  return done.targets.map((t): BoardLine => {
    const roll = t.total === null ? `${ability} save against ${against}` : `${ability} ${t.total} against ${against}`;
    return t.passed
      ? { kind: "margin", text: `${done.label} · ${roll}: holds` }
      : { kind: "margin", text: `${done.label} · ${roll}: fails. ${done.note}`, tone: "harm" };
  });
}
