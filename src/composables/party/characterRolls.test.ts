import { describe, expect, it } from "vitest";
import { IMPROVISED_ATTACK, spellAttackArgs, spellAttackArgsWithoutCaster, THROWN_ATTACK, UNARMED_ATTACK, weaponAttackFacts, type AttackFacts } from "./characterRolls";
import { testRolls } from "@/test/characterRolls";
import { characterRolls } from "./characterRolls";

const poisoned = { conditions: [{ name: "Poisoned" }] };

describe("spellAttackArgs", () => {
  it("adds the caster's bonus and states the attack as one made with a spell", () => {
    // Bug caught: a spell attack asked as a weapon attack, so a rule that waits on "with a spell" was offered, never applied.
    const feature = { feature: { id: "s", name: "Sharp Sight" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", with: "spell" } }] } };
    const args = spellAttackArgs(testRolls({}, { features: [feature] as never }), 7, null, false);
    expect(args.modifier).toBe(7);
    expect(args.modes).toEqual(["advantage"]);
  });

  it("Innate Sorcery is one more advantage source, which Poisoned cancels, never decided early", () => {
    // 5e: advantage with disadvantage is straight. Bug caught: Innate Sorcery forced to advantage over a disadvantage.
    const args = spellAttackArgs(testRolls(poisoned), 7, "advantage", true);
    expect([...(args.modes as string[])].sort()).toEqual(["advantage", "advantage", "disadvantage"]);
  });

  it("states nothing for a caster without Innate Sorcery or a pick", () => {
    expect(spellAttackArgs(testRolls({}), 7, null, false).modes).toEqual([]);
  });
});

describe("attack facts", () => {
  const onlyRanged = { feature: { id: "r", name: "Sharpshooter" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", delivery: "ranged" } }] } };
  const onlyUnarmed = { feature: { id: "u", name: "Brawler" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", with: "unarmed" } }] } };
  const modeOf = (f: unknown, facts: AttackFacts) => testRolls({}, { features: [f] as never }).attack(facts).mode;

  it("a ranged weapon is a ranged attack and a melee one is not", () => {
    // Bug caught: every weapon attack stated as melee (or not stated), so a ranged-only effect never applied.
    expect(modeOf(onlyRanged, weaponAttackFacts(true))).toBe("advantage");
    expect(modeOf(onlyRanged, weaponAttackFacts(false))).toBe("normal");
  });

  it("a thrown weapon is a ranged weapon attack", () => {
    expect(modeOf(onlyRanged, THROWN_ATTACK)).toBe("advantage");
  });

  it("an unarmed strike is made with unarmed, and an improvised weapon is not", () => {
    // Bug caught: an unarmed strike rolled as a plain weapon attack.
    expect(modeOf(onlyUnarmed, UNARMED_ATTACK)).toBe("advantage");
    expect(modeOf(onlyUnarmed, IMPROVISED_ATTACK)).toBe("normal");
  });

  it("an attack of unknown shape is offered the effects that wait on it, never applied", () => {
    // Bug caught: an unknown custom attack stated as melee, silently applying or denying a delivery-bound effect.
    const answer = testRolls({}, { features: [onlyRanged] as never }).attack();
    expect(answer.mode).toBe("normal");
    expect(answer.offers).toHaveLength(1);
  });
});

describe("spellAttackArgsWithoutCaster", () => {
  it("keeps Innate Sorcery and the player's pick as undecided modes, with the bare bonus", () => {
    // Bug caught: a caster missing from the party list rolled with the pick dropped or Innate Sorcery forgotten.
    expect(spellAttackArgsWithoutCaster(7, "disadvantage", true)).toEqual({
      modifier: 7,
      modes: ["advantage", "disadvantage"],
      modeReasons: ["Advantage: Innate Sorcery", "Disadvantage: the player's choice"],
      // Bug caught: a hand-built character roll without ownRoll left the player's pick unspent on a roll that is theirs.
      ownRoll: true,
    });
    expect(spellAttackArgsWithoutCaster(7, null, false)).toEqual({ modifier: 7, modes: [], modeReasons: [], ownRoll: true });
  });
});

describe("a toggled feature on a save", () => {
  const drawIn = { feature: { id: "di", name: "Draw In" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "save", abilities: ["str", "con"] }, mode: "advantage", when: { toggle: "draw_in" } }] } };
  // Bug caught: the character's switched-on toggles never reaching the sheet's save, so a feature that waits on one never applied.
  it("gives advantage on the save only while the toggle is switched on", () => {
    expect(testRolls({ class_choices: { draw_in_active: true } }, { features: [drawIn] as never }).save("con").mode).toBe("advantage");
    expect(testRolls({}, { features: [drawIn] as never }).save("con").mode).toBe("normal");
  });
});

describe("a toggled feature on a check and on initiative", () => {
  const checkFeature = { feature: { id: "k", name: "Keen" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "check", abilities: ["wis"] }, mode: "advantage", when: { toggle: "keen" } }] } };
  const initFeature = { feature: { id: "q", name: "Quick" }, mechanics: { passive: [{ kind: "d20_mode", test: { roll: "initiative" }, mode: "advantage", when: { toggle: "quick" } }] } };
  const dex = { dex: 14, initiative_bonus: 0 };

  // Bug caught: the switched-on toggle never reaching an ability check, so a feature that waits on it never applied.
  it("reaches an ability check only while it is switched on", () => {
    expect(testRolls({ class_choices: { keen_active: true } }, { features: [checkFeature] as never }).check("wis").mode).toBe("advantage");
    expect(testRolls({}, { features: [checkFeature] as never }).check("wis").mode).toBe("normal");
  });

  // Bug caught: the switched-on toggle never reaching initiative.
  it("reaches initiative only while it is switched on", () => {
    expect(testRolls({ ...dex, class_choices: { quick_active: true } }, { features: [initFeature] as never }).initiative().mode).toBe("advantage");
    expect(testRolls(dex, { features: [initFeature] as never }).initiative().mode).toBe("normal");
  });
});

describe("critFrom", () => {
  const champion = { feature: { id: "c", name: "Improved Critical" }, mechanics: { passive: [{ kind: "crit_range", from: 19, with: ["weapon"] }] } };
  const rolls = () => testRolls({}, { features: [champion] as never });

  // Bug: the character's own range was never asked, so a Champion's 19 was no critical in the combat tab or the chat.
  it("gives a Champion's 19 to a weapon attack and a keen blade's range to anyone", () => {
    expect(rolls().critFrom({ with: "weapon" })).toBe(19);
    expect(testRolls({}).critFrom({ with: "weapon" })).toBe(20);
    expect(testRolls({}).critFrom({ with: "weapon" }, 19)).toBe(19);
  });

  // Bug: the weapon's range replaced the character's instead of the wider of the two, so a keen blade took a Champion's 18 away.
  it("takes the wider of the character's range and the weapon's", () => {
    const superior = { feature: { id: "s", name: "Superior Critical" }, mechanics: { passive: [{ kind: "crit_range", from: 18, with: ["weapon"] }] } };
    expect(testRolls({}, { features: [superior] as never }).critFrom({ with: "weapon" }, 19)).toBe(18);
    expect(rolls().critFrom({ with: "weapon" }, 20)).toBe(19);
  });

  // Bug: a custom attack that may be a spell took the weapon range because its kind was not asked.
  it("gives a weapon-only range to no attack that does not say it is a weapon's", () => {
    expect(rolls().critFrom({})).toBe(20);
    expect(rolls().critFrom({ with: "spell" })).toBe(20);
    expect(rolls().critFrom(UNARMED_ATTACK)).toBe(20);
  });
});

describe("what the fight's events do to the character, on every roll", () => {
  const held = (effects: unknown[]) => [{ id: "gas:0", label: "Poison gas", shown: true, effects }] as never;
  const dis = (roll: string) => ({ kind: "d20_mode", test: { roll }, mode: "disadvantage" });

  it("fails if a check, a save, an attack or initiative skips an effect held for the character", () => {
    const rolls = testRolls({ dex: 14, initiative_bonus: 0 } as never, { fightEffects: held([dis("check"), dis("save"), dis("attack"), dis("initiative")]) });
    expect(rolls.check("dex").mode).toBe("disadvantage");
    expect(rolls.save("dex").mode).toBe("disadvantage");
    expect(rolls.attack().mode).toBe("disadvantage");
    expect(rolls.initiative().mode).toBe("disadvantage");
    expect(testRolls({ dex: 14, initiative_bonus: 0 } as never).save("dex").mode).toBe("normal");
  });

  // A condition an event imposes is judged like the condition itself: Restrained gives an attacker disadvantage on its attacks.
  it("fails if a condition an event imposes does not act on the character's own attack", () => {
    const rolls = testRolls({}, { fightEffects: held([{ kind: "condition", name: "Restrained" }]) });
    expect(rolls.attack().mode).toBe("disadvantage");
    expect(rolls.creature().conditions).toEqual([{ name: "Restrained" }]);
    // Poisoned gives disadvantage on ability checks, which the check's own conditions must carry.
    expect(testRolls({ dex: 14 } as never, { fightEffects: held([{ kind: "condition", name: "Poisoned" }]) }).check("dex").mode).toBe("disadvantage");
  });

  // The character's own custom rule (+1 on saves) and the event's (+2) each count once.
  it("fails if the event's rules replace the character's own or are counted twice", () => {
    const bonus = (n: number) => ({ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: n }] });
    const own = { rule_id: "r1", label: "Cold", value: 1, effects: [bonus(1)] };
    const rolls = testRolls({ rule_effects: [own] } as never, { fightEffects: held([bonus(2)]) });
    expect(rolls.save("con").bonus).toBe(3);
    expect(testRolls({ rule_effects: [own] } as never).save("con").bonus).toBe(1);
  });
});

describe("the optional rules on the sheet's rolls (#911 wave 10b)", () => {
  const FLAT = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const rollsWith = (extra: { flanking?: () => "unknown" | undefined; burden?: "encumbered" | "heavily_encumbered" | "over_encumbered" }) =>
    characterRolls({
      member: () => ({ ...FLAT, proficiency_bonus: 2, conditions: [], class_choices: {}, skill_proficiencies: {}, id: "pm" }) as never,
      features: () => [],
      level: () => 1,
      scores: () => FLAT,
      ruleset: () => "2014",
      settled: () => Promise.resolve(),
      ...(extra.flanking === undefined ? {} : { flanking: extra.flanking }),
      ...(extra.burden === undefined ? {} : { gear: () => ({ burden: extra.burden }) }),
    });

  // Bug caught: the sheet's melee attack in a fight never offering Flanking, so a player on the phone could not claim it.
  it("offers Flanking on a melee attack while the character is in a live fight at a table that plays with it", () => {
    const answer = rollsWith({ flanking: () => "unknown" }).attack({ delivery: "melee" });
    expect(answer.mode).toBe("normal");
    expect(answer.offers.map((o) => o.source.label)).toEqual(["Flanking"]);
  });

  it("offers nothing when the rule is off or no fight is live, or for a ranged attack", () => {
    expect(rollsWith({}).attack({ delivery: "melee" }).offers).toEqual([]);
    expect(rollsWith({ flanking: () => undefined }).attack({ delivery: "melee" }).offers).toEqual([]);
    expect(rollsWith({ flanking: () => "unknown" }).attack({ delivery: "ranged" }).offers).toEqual([]);
  });

  // Bug caught: the burden handed to the sheet's rolls with the gear but dropped before the d20, so a heavy character rolled straight.
  it("rolls a heavily encumbered character's weapon attack, Strength check and Dexterity save at disadvantage, and its speed down", () => {
    const heavy = rollsWith({ burden: "heavily_encumbered" });
    expect(heavy.attack({ delivery: "melee", with: "weapon" }).mode).toBe("disadvantage");
    expect(heavy.check("str").mode).toBe("disadvantage");
    expect(heavy.save("dex").mode).toBe("disadvantage");
    expect(heavy.initiative().mode).toBe("disadvantage");
    expect(rollsWith({}).attack({ delivery: "melee", with: "weapon" }).mode).toBe("normal");
    expect(rollsWith({ burden: "encumbered" }).check("str").mode).toBe("normal");
  });
});

describe("a DM's ruling for the next roll (#1437 t11)", () => {
  const ruling = { rule_id: "e1", label: "DM's ruling", value: null, effects: [{ kind: "d20_mode", mode: "advantage", test: { roll: "any" } }], source: "dm" as const, reason: "High ground", once_for: "m1" };

  // Bug caught: the sheet's roll leaving out the ruling, so the player rolls straight and the DM's grant sits unused.
  it("reaches the roll as a one-shot to claim, never as a standing mode", () => {
    const rolls = testRolls({ rule_effects: [ruling] } as never);
    // A check is answered from the member's own rules; a save and an attack from the creature the engine judges.
    for (const answer of [rolls.check("str"), rolls.save("dex"), rolls.attack()]) {
      const args = rolls.args(answer, 0);
      expect(args.oneShots).toEqual([expect.objectContaining({ claim: { member: "m1", effect: "e1" } })]);
      expect(args.modes).toEqual([]);
      // Bug caught: the sheet's roll not marked as the character's own, so the player's pick stays unspent on a roll that is theirs.
      expect(args.ownRoll).toBe(true);
    }
  });
});
