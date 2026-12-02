import { describe, expect, it } from "vitest";
import type { AppliedCondition } from "../../types/condition.types.ts";
import type { RollMode } from "../../systems/dnd5e/dice/rollMode.ts";
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import { reasonLabels } from "../../systems/dnd5e/engine/reasons.ts";
import { attackRollMode as attackAnswer, attackWith, autoCritOnHit, entryWeapon, entryWith, resolveAttack } from "./attackRoll.ts";

const base = { attackerConditions: [] as AppliedCondition[], targetConditions: [] as AppliedCondition[], delivery: "melee" as const, withinFiveFeet: true, ruleset: "2014" as const };

/** The answer for two creatures known by their conditions; `reasons` in words, as the fight shows them. */
function attackRollMode(input: Omit<Parameters<typeof attackAnswer>[0], "attacker" | "target"> & { attackerConditions: readonly AppliedCondition[]; targetConditions: readonly AppliedCondition[] }) {
  const { attackerConditions, targetConditions, ...rest } = input;
  const answer = attackAnswer({ ...rest, attacker: { conditions: attackerConditions }, target: { conditions: targetConditions } });
  return { ...answer, reasons: reasonLabels(answer.reasons, answer.mode) };
}
const feature = (passive: PassiveEffect[]) => [{ feature: { id: "f", name: "Hunter's Eye" }, mechanics: { passive } }];

describe("attackRollMode", () => {
  // SRD 5.2 "Conditions" (Poisoned, Invisible, Stunned, Prone), "Ranged Attacks in Close Combat"; PHB 2014 Exhaustion level 3 = disadvantage on attack rolls, 2024 uses a flat penalty instead
  it.each([
    ["attacker Poisoned", { attackerConditions: [{ name: "Poisoned" }] }, "disadvantage"],
    ["attacker Invisible", { attackerConditions: [{ name: "Invisible" }] }, "advantage"],
    ["target Stunned", { targetConditions: [{ name: "Stunned" }] }, "advantage"],
    ["target Invisible", { targetConditions: [{ name: "Invisible" }] }, "disadvantage"],
    ["target Prone within 5ft", { targetConditions: [{ name: "Prone" }] }, "advantage"],
    ["target Prone far", { targetConditions: [{ name: "Prone" }], withinFiveFeet: false }, "disadvantage"],
    ["ranged with a hostile next to the attacker", { delivery: "ranged" as const, hostileWithinFiveFeetOfAttacker: true }, "disadvantage"],
    ["ranged at long range", { delivery: "ranged" as const, withinFiveFeet: false, longRange: true }, "disadvantage"],
    ["ranged far, nothing else", { delivery: "ranged" as const, withinFiveFeet: false }, "normal"],
    ["2014 exhaustion 3", { attackerConditions: [{ name: "Exhaustion", level: 3 }] }, "disadvantage"],
    ["2024 exhaustion 3 gives no disadvantage", { attackerConditions: [{ name: "Exhaustion", level: 3 }], ruleset: "2024" as const }, "normal"],
    ["DM advantage", { dmMode: "advantage" as const }, "advantage"],
  ])("%s", (_n, over, mode) => {
    const r = attackRollMode({ ...base, ...over });
    expect(r.mode).toBe(mode);
    if (mode !== "normal") expect(r.reasons.length).toBeGreaterThan(0);
  });

  // PHB 2014 "Advantage and Disadvantage": any number of each cancels to a straight roll
  it("advantage and disadvantage cancel regardless of count", () => {
    const r = attackRollMode({ ...base, attackerConditions: [{ name: "Poisoned" }, { name: "Prone" }], targetConditions: [{ name: "Stunned" }, { name: "Blinded" }] });
    expect(r.mode).toBe("normal");
  });
  it("a late source never flips an already cancelled roll", () => {
    // Poisoned attacker (dis) vs Stunned (adv) + Prone within 5 ft (adv): straight, not advantage.
    const r = attackRollMode({ ...base, attackerConditions: [{ name: "Poisoned" }], targetConditions: [{ name: "Stunned" }, { name: "Prone" }] });
    expect(r.mode).toBe("normal");
    expect(r.reasons).toHaveLength(3);
  });
  it("ranged, Poisoned, Restrained target, enemy adjacent: one advantage, two disadvantages -> straight", () => {
    const r = attackRollMode({
      ...base,
      delivery: "ranged",
      hostileWithinFiveFeetOfAttacker: true,
      attackerConditions: [{ name: "Poisoned" }],
      targetConditions: [{ name: "Restrained" }],
    });
    expect(r.mode).toBe("normal");
  });
  // Bug: one input ("within 5 ft") meant both "attacker next to the target" and "hostile next to the attacker", so a
  // ranged shot at an adjacent target was priced right only by accident and a hostile beside the attacker was invisible.
  it("the target being 5 ft away is not itself read as close combat: the caller states the hostile beside the attacker", () => {
    const r = attackRollMode({ ...base, delivery: "ranged", withinFiveFeet: true });
    expect(r.mode).toBe("normal");
  });
  it("a melee attack ignores both ranged facts", () => {
    const r = attackRollMode({ ...base, delivery: "melee", hostileWithinFiveFeetOfAttacker: true, longRange: true });
    expect(r.mode).toBe("normal");
  });
  it("a hostile next to the attacker, not the target, gives a ranged attack on a far target disadvantage (PHB 2014 ch. 9 \"Ranged Attacks in Close Combat\")", () => {
    const r = attackRollMode({ ...base, delivery: "ranged", withinFiveFeet: false, hostileWithinFiveFeetOfAttacker: true });
    expect(r.mode).toBe("disadvantage");
    expect(r.reasons).toEqual(["Ranged attack with an enemy within 5 ft"]);
  });
  it("close combat and long range together are still one disadvantage, not two that cancel anything", () => {
    const r = attackRollMode({ ...base, delivery: "ranged", withinFiveFeet: false, hostileWithinFiveFeetOfAttacker: true, longRange: true });
    expect(r.mode).toBe("disadvantage");
  });
  it("DM override cancels a condition", () => {
    expect(attackRollMode({ ...base, attackerConditions: [{ name: "Poisoned" }], dmMode: "advantage" }).mode).toBe("normal");
  });
  it("names the prone cause", () => {
    expect(attackRollMode({ ...base, targetConditions: [{ name: "Prone" }] }).reasons).toContain("target Prone within 5 ft");
  });
});

describe("Dodge against an attack (PHB 2014 ch. 9 \"Dodge\")", () => {
  const dodging = { name: "Dodging" };
  // Bug: only Incapacitated ended the benefit; a Grappled or Restrained dodger (Speed 0) kept it.
  it.each(["Grappled", "Restrained"])("is lost when the dodger is %s, which sets its Speed to 0", (name) => {
    const r = attackRollMode({ ...base, targetConditions: [dodging, { name }] });
    // Hand-worked: Restrained gives attackers advantage and Dodge is lost, so advantage; Grappled leaves a straight roll.
    expect(r.reasons).not.toContain("target is Dodging");
    expect(r.mode).toBe(name === "Restrained" ? "advantage" : "normal");
  });
  // PHB 2014 appendix A "Exhaustion" level 5: speed reduced to 0, so Dodge is lost and the attack is a straight roll.
  it("fails if a 2014 dodger at Exhaustion level 5 keeps disadvantage on attacks against it, or a 2024 one loses it", () => {
    const tired = { name: "Exhaustion", level: 5 };
    expect(attackRollMode({ ...base, targetConditions: [dodging, tired] }).mode).toBe("normal");
    expect(attackRollMode({ ...base, ruleset: "2024", targetConditions: [dodging, tired] }).mode).toBe("disadvantage");
  });
  it("still applies to a dodger that can move", () => {
    expect(attackRollMode({ ...base, targetConditions: [dodging] }).mode).toBe("disadvantage");
  });
});

describe("autoCritOnHit", () => {
  // SRD 5.2 "Paralyzed" / "Unconscious": a hit from within 5 feet is a critical hit
  it.each([
    [[{ name: "Paralyzed" }], true, true],
    [[{ name: "Unconscious" }], true, true],
    [[{ name: "Paralyzed" }], false, false],
    [[{ name: "Stunned" }], true, false],
    [[], true, false],
  ])("%j within5=%s", (c, w, e) => expect(autoCritOnHit({ conditions: c }, w, "2014")).toBe(e));
});

describe("resolveAttack", () => {
  it("hits on meeting AC", () => expect(resolveAttack({ d20: 10, bonus: 5, targetAc: 15 }).hit).toBe(true));
  it("misses below AC", () => expect(resolveAttack({ d20: 9, bonus: 5, targetAc: 15 }).hit).toBe(false));
  // SRD 5.2 "D20 Tests": natural 20 always hits, natural 1 always misses
  it("nat 1 misses despite huge bonus", () => {
    const r = resolveAttack({ d20: 1, bonus: 50, targetAc: 10 });
    expect(r).toMatchObject({ hit: false, fumble: true, critical: false, total: 51 });
  });
  it("nat 20 hits AC 30 and crits", () => {
    expect(resolveAttack({ d20: 20, bonus: 0, targetAc: 30 })).toMatchObject({ hit: true, critical: true });
  });
  it("widened crit range", () => {
    expect(resolveAttack({ d20: 19, bonus: 11, targetAc: 30, critOn: 19 })).toMatchObject({ hit: true, critical: true });
    // Bug: a wider critical range making a 19 hit whatever the armor class, which only a 20 does.
    expect(resolveAttack({ d20: 19, bonus: 0, targetAc: 30, critOn: 19 })).toMatchObject({ hit: false, critical: false });
  });
  it("autoCrit only on a hit", () => {
    expect(resolveAttack({ d20: 15, bonus: 0, targetAc: 10, autoCrit: true }).critical).toBe(true);
    expect(resolveAttack({ d20: 5, bonus: 0, targetAc: 10, autoCrit: true }).critical).toBe(false);
  });
  it("applies the exhaustion penalty", () => {
    expect(resolveAttack({ d20: 12, bonus: 4, targetAc: 16, d20Bonus: -2 }).hit).toBe(false);
  });
  // Bug: a floor on the natural roll (Reliable Talent's kind) was ignored on an attack, or it moved the natural 1 and 20 too.
  it("a floor raises the die the total uses but never the natural 1 that always misses", () => {
    expect(resolveAttack({ d20: 4, bonus: 5, targetAc: 15, floor: 10 })).toMatchObject({ total: 15, hit: true });
    expect(resolveAttack({ d20: 1, bonus: 20, targetAc: 5, floor: 10 })).toMatchObject({ natural: 1, fumble: true, hit: false });
  });
});

describe("one composition: features, facts and picks are sources like the conditions", () => {
  // Bug: the attacker's own features never reached the roll, so a feature's advantage was lost in a fight.
  it("an attacker's feature gives advantage that cancels a condition's disadvantage", () => {
    const features = feature([{ kind: "d20_mode", test: { roll: "attack", delivery: "ranged" }, mode: "advantage" }]);
    const poisoned = { conditions: [{ name: "Poisoned" }], features };
    expect(attackAnswer({ attacker: poisoned, target: { conditions: [] }, delivery: "ranged", withinFiveFeet: false, ruleset: "2024" }).mode).toBe("normal");
    expect(attackAnswer({ attacker: poisoned, target: { conditions: [] }, delivery: "melee", withinFiveFeet: true, ruleset: "2024" }).mode).toBe("disadvantage");
  });

  // Bug: the 2024 Exhaustion penalty was added by each caller, and the one that forgot (the tactics' save chance) was wrong.
  it("the 2024 Exhaustion penalty comes out of the answer's bonus, and 2014 has none", () => {
    const tired = [{ name: "Exhaustion", level: 3 }];
    expect(attackAnswer({ attacker: { conditions: tired }, target: { conditions: [] }, delivery: "melee", withinFiveFeet: true, ruleset: "2024" }).bonus).toBe(-6);
    expect(attackAnswer({ attacker: { conditions: tired }, target: { conditions: [] }, delivery: "melee", withinFiveFeet: true, ruleset: "2014" }).bonus).toBe(0);
  });

  // Bug: the DM's mode and the player's pick were combined pairwise outside the roll, so a third source could flip them.
  it("the DM's mode and the player's pick are sources: either one cancels a condition's disadvantage into a straight roll", () => {
    const r = (dm: RollMode | undefined, player: RollMode | undefined) =>
      attackAnswer({ attacker: { conditions: [{ name: "Poisoned" }] }, target: { conditions: [] }, delivery: "melee", withinFiveFeet: true, ruleset: "2024", dmMode: dm, playerMode: player });
    expect(r("advantage", undefined).mode).toBe("normal");
    expect(r(undefined, "advantage").mode).toBe("normal");
    expect(r("advantage", "advantage").mode).toBe("normal");
    expect(reasonLabels(r("advantage", undefined).reasons, "normal")).toEqual(["DM sets advantage (advantage)", "Poisoned (disadvantage)"]);
  });

  it("says whose effect it is: the target's condition reads \"target ...\", the attacker's by its name", () => {
    const answer = attackAnswer({ attacker: { conditions: [{ name: "Poisoned" }] }, target: { conditions: [{ name: "Stunned" }] }, delivery: "melee", withinFiveFeet: true, ruleset: "2024" });
    expect(reasonLabels(answer.reasons)).toEqual(["target Stunned", "Poisoned"]);
  });

  it("states Dodging as the target's", () => {
    expect(attackRollMode({ ...base, targetConditions: [{ name: "Dodging" }] }).reasons).toEqual(["target is Dodging"]);
  });

  it("an attack that does not say whether the attacker is near offers Prone's advantage and disadvantage instead of picking one", () => {
    const answer = attackAnswer({ attacker: { conditions: [] }, target: { conditions: [{ name: "Prone" }] }, ruleset: "2014" });
    expect(answer.mode).toBe("normal");
    expect(answer.offers).toHaveLength(2);
  });

  // Bug: Dodging read the attacker's Invisible only on the attacker, never offered itself as a fact of the roll.
  it("Dodging is a fact of the roll: it cancels a feature's advantage like any source", () => {
    const features = feature([{ kind: "d20_mode", test: { roll: "attack" }, mode: "advantage" }]);
    expect(attackAnswer({ attacker: { conditions: [], features }, target: { conditions: [{ name: "Dodging" }] }, delivery: "melee", withinFiveFeet: true, ruleset: "2024" }).mode).toBe("normal");
  });
});

describe("attackWith", () => {
  // Bug caught: a spell attack read as a weapon attack (or the reverse), so weapon-only and spell-only effects swapped places.
  it.each([
    ["Melee Weapon Attack: +4 to hit, reach 5 ft.", "weapon"],
    ["Ranged Spell Attack: +6 to hit", "spell"],
    ["<em>Melee or Ranged Weapon Attack:</em> +5", "weapon"],
    ["melee spell attack", "spell"],
  ] as const)("%s is a %s attack", (description, expected) => expect(attackWith({ description })).toBe(expected));
  it("is left unstated when the prose does not say (a 2024 block's roll, or no prose), never guessed", () => {
    expect(attackWith({ description: "Melee Attack Roll: +5, reach 5 ft." })).toBeUndefined();
    expect(attackWith({ description: "" })).toBeUndefined();
  });
});

describe("entryWith", () => {
  // Bug caught: the prose line read before the structure (or the structure ignored), so a character's weapon or a cast spell was left unstated.
  it("reads the structure first, then the printed attack line, else says nothing", () => {
    const structured = (made?: "weapon" | "spell" | "unarmed") => ({ attack: { delivery: "melee" as const, bonus: 1, hit: [], ...(made === undefined ? {} : { with: made }) } });
    expect(entryWith({ description: "", structured: structured("unarmed") })).toBe("unarmed");
    expect(entryWith({ description: "Melee Weapon Attack: +4", structured: structured("spell") })).toBe("spell");
    expect(entryWith({ description: "Melee Weapon Attack: +4", structured: structured() })).toBe("weapon");
    expect(entryWith({ description: "", structured: structured() })).toBeUndefined();
  });
});

describe("Archery: a bonus to attack rolls made with ranged weapons", () => {
  // SRD 5.1 "Fighting Style: Archery": "+2 bonus to attack rolls you make with ranged weapons". The weapon's kind, not the attack's delivery: a thrown dagger is a melee weapon.
  const archery = feature([{ kind: "d20_bonus", test: { roll: "attack", weapon: "ranged", with: "weapon" }, add: [{ kind: "flat", value: 2 }] }]);
  const roll = (facts: { delivery?: "melee" | "ranged"; with?: "weapon" | "spell" | "unarmed"; weapon?: "melee" | "ranged" }) =>
    attackAnswer({ ...base, attacker: { conditions: [], features: archery }, target: { conditions: [] }, ...facts });

  // Bug caught: Archery on every ranged attack (a thrown dagger, a javelin, a handaxe), which the book does not give, or on none.
  it("adds to a bow and to a thrown ranged weapon (a dart), and not to a thrown melee weapon", () => {
    expect(roll({ delivery: "ranged", with: "weapon", weapon: "ranged" }).bonus).toBe(2);
    expect(roll({ delivery: "ranged", with: "weapon", weapon: "ranged" }).bonus).toBe(2);
    expect(roll({ delivery: "ranged", with: "weapon", weapon: "melee" }).bonus).toBe(0);
    expect(roll({ delivery: "melee", with: "weapon", weapon: "melee" }).bonus).toBe(0);
  });
  // A bow used within 5 feet is still a ranged weapon attack. Bug caught: the style tied to the delivery, so a bow at melee range lost it.
  it("keeps the bonus on a ranged weapon used at melee range", () => {
    expect(roll({ delivery: "melee", with: "weapon", weapon: "ranged" }).bonus).toBe(2);
  });
  // Bug caught: the style applied to a spell attack, or guessed for an attack that does not say what it is made with: it is offered, never applied.
  it("applies to no spell or unarmed attack, and only offers itself when the weapon is not stated", () => {
    expect(roll({ delivery: "ranged", with: "spell" }).bonus).toBe(0);
    expect(roll({ delivery: "melee", with: "unarmed" }).bonus).toBe(0);
    const unstated = roll({ delivery: "ranged", with: "weapon" });
    expect(unstated.bonus).toBe(0);
    expect(unstated.offers).toHaveLength(1);
  });
  // The weapon kind of an entry comes from its builder: unstated when it did not say.
  it("reads the weapon's kind from an entry's structure", () => {
    expect(entryWeapon({ structured: { attack: { weapon: { ranged: true } } } })).toBe("ranged");
    expect(entryWeapon({ structured: { attack: { weapon: { ranged: false } } } })).toBe("melee");
    expect(entryWeapon({ structured: { attack: { weapon: {} } } })).toBeUndefined();
    expect(entryWeapon({ structured: {} })).toBeUndefined();
  });
});

describe("Flanking (DMG 2014 ch. 8, the optional rule)", () => {
  const poisoned = [{ name: "Poisoned" }];

  // Bug caught: the ally the map found not turned into advantage, or its name left out of the reason the table reads.
  it("gives a melee attack advantage and names the ally", () => {
    const answer = attackRollMode({ ...base, attackerConditions: [], targetConditions: [], flanking: { ally: "Brenna" } });
    expect(answer.mode).toBe("advantage");
    expect(answer.reasons).toEqual(["Flanking: Brenna"]);
  });

  it("is nothing at all when the rule is off (no flanking given)", () => {
    expect(attackRollMode({ ...base, attackerConditions: [], targetConditions: [] }).mode).toBe("normal");
  });

  // Bug caught: flanking applied to a ranged attack, which the rule does not cover ("melee attack rolls").
  it("does not help a ranged attack", () => {
    expect(attackRollMode({ ...base, delivery: "ranged", withinFiveFeet: false, attackerConditions: [], targetConditions: [], flanking: { ally: "Brenna" } }).mode).toBe("normal");
  });

  // PHB 2014 ch. 7: one advantage and one disadvantage cancel, so a Poisoned flanker rolls straight.
  it("cancels against disadvantage from another source", () => {
    const answer = attackRollMode({ ...base, attackerConditions: poisoned, targetConditions: [], flanking: { ally: "Brenna" } });
    expect(answer.mode).toBe("normal");
    expect([...answer.reasons].sort()).toEqual(["Flanking: Brenna (advantage)", "Poisoned (disadvantage)"]);
  });

  it("does not stack with another advantage", () => {
    expect(attackRollMode({ ...base, attackerConditions: [], targetConditions: [{ name: "Stunned" }], flanking: { ally: "Brenna" } }).mode).toBe("advantage");
  });

  // With no positions to read the advantage is only offered: the answer stays straight, and accepting the offer makes it advantage.
  it("offers the advantage to tick when no places are known, and applies it once accepted", () => {
    const asked = attackAnswer({ ...base, attacker: { conditions: [] }, target: { conditions: [] }, flanking: "unknown" });
    expect(asked.mode).toBe("normal");
    expect(asked.offers.map((o) => o.source.label)).toEqual(["Flanking"]);
    const taken = attackAnswer({ ...base, attacker: { conditions: [] }, target: { conditions: [] }, flanking: "unknown", accepted: asked.offers });
    expect(taken.mode).toBe("advantage");
    expect(taken.offers).toEqual([]);
  });

  it("offers nothing for a ranged attack, or when the rule is off", () => {
    expect(attackAnswer({ ...base, delivery: "ranged", withinFiveFeet: false, attacker: { conditions: [] }, target: { conditions: [] }, flanking: "unknown" }).offers).toEqual([]);
    expect(attackAnswer({ ...base, attacker: { conditions: [] }, target: { conditions: [] } }).offers).toEqual([]);
  });

  // The map's answer and the person's tick are one source: the roll is advantage once, not twice.
  it("counts the map's ally and an accepted offer once", () => {
    const offered = attackAnswer({ ...base, attacker: { conditions: [] }, target: { conditions: [] }, flanking: "unknown" }).offers;
    const answer = attackAnswer({ ...base, attacker: { conditions: [] }, target: { conditions: [] }, flanking: { ally: "Brenna" }, accepted: offered });
    expect(reasonLabels(answer.reasons, answer.mode)).toHaveLength(1);
  });
});
