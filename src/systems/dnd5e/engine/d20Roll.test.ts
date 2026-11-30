import { describe, expect, it } from "vitest";
import type { PassiveEffect, Sourced } from "./effects.types.ts";
import { labelledDice, reasonLabels } from "./reasons.ts";
import { askD20, resolveD20, withOffers } from "./resolve.ts";
import { pickedModes, situational } from "./situation.ts";
import type { EngineSubject } from "./subject.types.ts";

const subject = (passive: PassiveEffect[] = [], over: Partial<EngineSubject> = {}): EngineSubject => ({
  level: 5,
  proficiencyBonus: 4,
  abilityScores: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
  conditions: [],
  features: passive.length === 0 ? [] : [{ feature: { id: "f", name: "Feat" }, mechanics: { passive } }],
  armor: "none",
  shield: null,
  toggles: [],
  speeds: { walk: 30 },
  senses: {},
  size: "medium",
  ...over,
});
const ctx = { ruleset: "2024" } as const;

describe("situation: the facts of one roll compose with everything else, once", () => {
  // Bug: a fact of the roll folded in pairwise (the old attackRollMode did it by hand), so a late source flipped a cancelled roll.
  it("an advantage from the creature and a disadvantage from the roll's own facts cancel", () => {
    const s = subject([{ kind: "d20_mode", test: { roll: "attack" }, mode: "advantage" }]);
    const long = situational("long-range", "Long range", "disadvantage", { roll: "attack", delivery: "ranged" });
    expect(askD20(s, { ...ctx, test: { roll: "attack", delivery: "ranged" }, situation: [long] }).mode).toBe("normal");
    expect(askD20(s, { ...ctx, test: { roll: "attack", delivery: "ranged" }, situation: [long, situational("c", "Close", "disadvantage")] }).mode).toBe("normal");
  });

  // Bug: a situational effect applied to every roll because its filter was ignored.
  it("a situational effect applies only to the rolls its filter covers", () => {
    const dodge = situational("dodging", "Dodging on a Dexterity save", "advantage", { roll: "save", abilities: ["dex"] });
    expect(askD20(subject(), { ...ctx, test: { roll: "save", ability: "dex" }, situation: [dodge] }).mode).toBe("advantage");
    expect(askD20(subject(), { ...ctx, test: { roll: "save", ability: "con" }, situation: [dodge] }).mode).toBe("normal");
    expect(askD20(subject(), { ...ctx, test: { roll: "attack" }, situation: [dodge] }).mode).toBe("normal");
  });

  it("the DM's mode and the player's pick are sources: a normal pick adds nothing, two opposite picks cancel", () => {
    expect(pickedModes({ dm: "normal" })).toEqual([]);
    expect(askD20(subject(), { ...ctx, test: { roll: "attack" }, situation: pickedModes({ dm: "advantage", player: "disadvantage" }) }).mode).toBe("normal");
    expect(askD20(subject(), { ...ctx, test: { roll: "attack" }, situation: pickedModes({ dm: "advantage" }) }).mode).toBe("advantage");
  });
});

describe("one source counts once however many ways it arrives", () => {
  const bless: PassiveEffect = { kind: "d20_mode", test: { roll: "save" }, mode: "advantage" };
  const bonus = (n: number): PassiveEffect => ({ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: n }] });

  // Bug caught: situation effects and accepted offers were concatenated without de-duplication, so a source present in
  // both (or accepted twice) was listed, and counted, twice.
  it("an effect in the situation and also accepted is one reason", () => {
    const s = subject();
    const effect: Sourced = { effect: bless, source: { kind: "condition", id: "bless", label: "Bless" } };
    const answer = withOffers(s, { ...ctx, test: { roll: "save", ability: "wis" }, situation: [effect] }, [effect, effect]);
    expect(answer.reasons.filter((r) => r.source.id === "bless")).toHaveLength(1);
  });

  it("two different effects of one source both count", () => {
    const from = { kind: "condition", id: "buff", label: "Buff" } as const;
    const answer = askD20(subject(), { ...ctx, test: { roll: "save", ability: "wis" }, situation: [{ effect: bless, source: from }, { effect: bonus(2), source: from }, { effect: bonus(3), source: from }] });
    expect(answer.mode).toBe("advantage");
    expect(answer.bonus).toBe(5);
  });
});

describe("offers: apply when known, offer otherwise", () => {
  const vsFear: PassiveEffect = { kind: "d20_mode", test: { roll: "save", against: ["frightened"] }, mode: "advantage" };

  // Bug: an effect that waits on what the save resists was silently dropped (or silently applied) when the caller did not say.
  it("a save that does not state what it resists offers the effect instead of applying it", () => {
    const answer = askD20(subject([vsFear]), { ...ctx, test: { roll: "save", ability: "wis" } });
    expect(answer.mode).toBe("normal");
    expect(answer.offers.map((o) => o.source.id)).toEqual(["f"]);
  });

  it("a save that states what it resists applies the effect and offers nothing", () => {
    const hit = askD20(subject([vsFear]), { ...ctx, test: { roll: "save", ability: "wis", against: ["Frightened"] } });
    expect(hit.mode).toBe("advantage");
    expect(hit.offers).toEqual([]);
  });

  // Bug: "stated but different" offered anyway, so the DM was asked about advantage against fear on a save against poison.
  it("a save that states something else offers nothing, and a stated empty list is known", () => {
    expect(askD20(subject([vsFear]), { ...ctx, test: { roll: "save", ability: "wis", against: ["poison"] } }).offers).toEqual([]);
    expect(askD20(subject([vsFear]), { ...ctx, test: { roll: "save", ability: "wis", against: [] } }).offers).toEqual([]);
  });

  it("an attack with its delivery, weapon and distance unstated offers each effect that names one", () => {
    const s = subject([
      { kind: "d20_mode", test: { roll: "attack", delivery: "ranged" }, mode: "advantage" },
      { kind: "d20_bonus", test: { roll: "attack", with: "spell" }, add: [{ kind: "flat", value: 1 }] },
      { kind: "d20_mode", test: { roll: "attack", within_five_feet: true }, mode: "disadvantage" },
    ]);
    const answer = askD20(s, { ...ctx, test: { roll: "attack" } });
    expect(answer.offers).toHaveLength(3);
    expect(answer.mode).toBe("normal");
    expect(askD20(s, { ...ctx, test: { roll: "attack", delivery: "melee", with: "weapon", within_five_feet: false } }).offers).toEqual([]);
  });

  it("a check with no stated proficiency offers Jack of All Trades; a proficient one is known and does not", () => {
    const jack = subject([{ kind: "d20_bonus", test: { roll: "check", unproficient_only: true }, add: [{ kind: "proficiency", multiplier: 0.5 }] }]);
    expect(askD20(jack, { ...ctx, test: { roll: "check", ability: "str" } }).offers).toHaveLength(1);
    expect(askD20(jack, { ...ctx, test: { roll: "check", ability: "str", proficient: true } }).offers).toEqual([]);
    expect(askD20(jack, { ...ctx, test: { roll: "check", ability: "str", proficient: false } }).bonus).toBe(2);
  });

  // Bug: a toggle that is off was offered, asking the DM about something already known to be false.
  it("an effect behind a toggle that is off is never offered", () => {
    const rage = subject([{ kind: "d20_mode", test: { roll: "attack", delivery: "melee" }, mode: "advantage", when: { toggle: "raging" } }]);
    expect(askD20(rage, { ...ctx, test: { roll: "attack" } }).offers).toEqual([]);
  });

  // Bug: a concentration or death save has nothing unstated about it, so it must not offer the "against" kind of effect.
  it("a concentration save and a death save never offer", () => {
    const s = subject([vsFear]);
    expect(askD20(s, { ...ctx, test: { roll: "concentration" } }).offers).toEqual([]);
    expect(askD20(s, { ...ctx, test: { roll: "death_save" } }).offers).toEqual([]);
  });

  it("the target's `against` effects are offered too", () => {
    const target = subject([{ kind: "d20_mode", side: "against", test: { roll: "attack", delivery: "ranged" }, mode: "disadvantage" }]);
    const answer = askD20(subject(), { ...ctx, test: { roll: "attack" }, target });
    expect(answer.offers).toHaveLength(1);
    expect(withOffers(subject(), { ...ctx, test: { roll: "attack" }, target }, answer.offers).mode).toBe("disadvantage");
  });

  // Bug: an accepted offer kept being offered, or never joined the composition.
  it("an accepted offer joins the one composition and is no longer offered", () => {
    const s = subject([vsFear, { kind: "d20_mode", test: { roll: "save" }, mode: "disadvantage" }]);
    const first = askD20(s, { ...ctx, test: { roll: "save", ability: "wis" } });
    expect(first.mode).toBe("disadvantage");
    const second = withOffers(s, { ...ctx, test: { roll: "save", ability: "wis" } }, first.offers);
    expect(second.mode).toBe("normal");
    expect(second.offers).toEqual([]);
  });
});

describe("reasons in words", () => {
  const sourced = (effect: PassiveEffect, label: string, id = label.toLowerCase()): Sourced => ({ effect, source: { kind: "condition", id, label } });

  it("a roll against the bearer says it is the target's, with the distance a Prone target cares about", () => {
    const labels = reasonLabels([
      sourced({ kind: "d20_mode", side: "against", test: { roll: "attack", within_five_feet: true }, mode: "advantage" }, "Prone"),
      sourced({ kind: "d20_mode", test: { roll: "attack" }, mode: "advantage" }, "Invisible"),
    ], "advantage");
    expect(labels).toEqual(["target Prone within 5 ft", "Invisible"]);
  });

  // Bug: a roll that came out straight showed no reasons, so the DM could not see what cancelled.
  it("a straight roll says which way each source pointed", () => {
    const reasons = askD20(subject([], { conditions: [{ name: "Poisoned" }, { name: "Invisible" }] }), { ...ctx, test: { roll: "attack" } }).reasons;
    expect(reasonLabels(reasons, "normal")).toEqual(["Invisible (advantage)", "Poisoned (disadvantage)"]);
    expect(reasonLabels(reasons.slice(0, 1), "advantage")).toEqual(["Invisible"]);
  });

  it("names a flat bonus with its sign, a dice bonus with its dice, and a floor with its number", () => {
    const labels = reasonLabels([
      sourced({ kind: "d20_bonus", test: { roll: "any" }, add: [{ kind: "flat", value: -4 }] }, "Exhaustion 2"),
      sourced({ kind: "d20_bonus", test: { roll: "save" }, add: [], dice: "1d4" }, "Bless"),
      sourced({ kind: "d20_floor", test: { roll: "check" }, min_die: 10 }, "Reliable Talent"),
    ]);
    expect(labels).toEqual(["Exhaustion 2 -4", "Bless +1d4", "Reliable Talent (natural 10 at least)"]);
  });

  it("lists the dice a roll adds with the source of each, in the order the answer lists them", () => {
    const s = subject([{ kind: "d20_bonus", test: { roll: "save" }, add: [], dice: "1d4" }]);
    const answer = resolveD20(s, { ...ctx, test: { roll: "save", ability: "wis" } });
    expect(answer.value.dice).toEqual(["1d4"]);
    expect(labelledDice(answer.reasons)).toEqual([{ name: "Feat", dice: "1d4" }]);
  });
});

describe("an amount is its bearer's", () => {
  const ward: PassiveEffect = { kind: "d20_bonus", side: "against", test: { roll: "attack" }, add: [{ kind: "ability", ability: "dex" }] };
  // Bug: the target's `against` bonus was valued with the ATTACKER's scores, so a dexterous attacker was penalised by a clumsy target's ward.
  it("a bonus the target gives against attackers is worked out from the target's ability, not the attacker's", () => {
    const attacker = subject([], { abilityScores: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 } });
    const target = subject([ward], { abilityScores: { str: 10, dex: 8, con: 10, int: 10, wis: 10, cha: 10 } });
    expect(askD20(attacker, { ...ctx, test: { roll: "attack" }, target }).bonus).toBe(-1);
  });
});
