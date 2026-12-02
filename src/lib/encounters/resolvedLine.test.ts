import { describe, expect, it } from "vitest";
import type { ResolvedAction } from "@/rules/fight/fightState";
import { describeResolvedAction } from "./resolvedLine";

const nameOf = (id: string) => ({ ogre: "Ogre", fresco: "Fresco" })[id] ?? id;
const attack = (over: Partial<Extract<ResolvedAction, { kind: "attack" }>>): ResolvedAction => ({
  kind: "attack", attackerId: "ogre", targetId: "fresco", action: "Greatclub", natural: 14, total: 19, targetAc: 15, cover: null, coverAc: 0,
  mode: "normal", hit: true, critical: false, fumble: false, damage: [], damageTotal: 9, dying: null, save: null, ...over,
});

describe("describeResolvedAction", () => {
  it("fails if a miss is told as a hit or still quotes damage", () => {
    const line = describeResolvedAction(attack({ hit: false, total: 8, damageTotal: 0 }), nameOf);
    expect(line).toBe("Ogre attacks Fresco with Greatclub: miss, 8 against AC 15.");
  });

  it("fails if a hit does not say the damage taken or that the target dropped", () => {
    const line = describeResolvedAction(attack({ dying: "dropped" }), nameOf);
    expect(line).toBe("Ogre attacks Fresco with Greatclub: hit, 19 against AC 15, 9 damage and drops to 0 hit points.");
  });

  // Bug caught: a hit turned into a miss by the target's Shield told as a plain miss, with no word of why the total beat the armour class it quotes.
  it("fails if a Shield that turned a hit aside is not said after the numbers it changed", () => {
    const line = describeResolvedAction(attack({ hit: false, total: 15, targetAc: 17, damageTotal: 0, reaction: { by: "fresco", spell: "Shield" } }), nameOf);
    expect(line).toBe("Ogre attacks Fresco with Greatclub: miss, 15 against AC 17, but Shield turns it aside.");
  });

  it("fails if a save made and a save failed read the same", () => {
    const base = { targetId: "fresco", natural: 9, total: 12, autoFail: false, coverBonus: 0 as const, share: "half" as const, damage: [], dying: null, conditionsApplied: [], conditionsImmune: [] };
    const made = describeResolvedAction({ kind: "save", attackerId: "ogre", action: "Fire Breath", ability: "dex", dc: 13, targets: [{ ...base, success: true, damageTotal: 5 }] }, nameOf);
    const failed = describeResolvedAction({ kind: "save", attackerId: "ogre", action: "Fire Breath", ability: "dex", dc: 13, targets: [{ ...base, success: false, damageTotal: 10 }] }, nameOf);
    expect(made).toContain("Fresco makes the save (12), takes 5 damage.");
    expect(failed).toContain("Fresco fails the save (12), takes 10 damage.");
  });
});

describe("describeResolvedAction: a rule's card", () => {
  const card = (passed: boolean) => ({ kind: "rule_event" as const, label: "Massive damage: Fresco", ability: "con" as const, dc: 15, note: "System Shock", targets: [{ instanceId: "fresco", total: 9, passed }] });
  // Bug caught: the mark told for a save every creature passed, so the DM's line announces a System Shock that never landed.
  it("tells the mark only when a creature failed", () => {
    expect(describeResolvedAction(card(false), nameOf)).toBe("Massive damage: Fresco. Fresco fails the CON save (9 against DC 15). System Shock");
    expect(describeResolvedAction(card(true), nameOf)).toBe("Massive damage: Fresco. Fresco holds the CON save (9 against DC 15).");
  });
});

describe("describeResolvedAction: break free", () => {
  const tried = (success: boolean) => ({ kind: "break_free" as const, instanceId: "fresco", name: "Restrained", ability: "str" as const, natural: 11, total: 14, dc: 14, success });
  // Bug caught: a freed creature and a held one read the same, so the DM cannot tell from the line whether the hold is gone.
  it("says who tried, with what, against which DC, and whether it worked", () => {
    expect(describeResolvedAction(tried(true), nameOf)).toBe("Fresco tries to break free of Restrained with a STR check: 14 (a 11 on the die) against DC 14, and is free.");
    expect(describeResolvedAction(tried(false), nameOf)).toContain("and stays held.");
  });

  // Bug caught: a boon's line naming only the first target, or joining three names with bare commas.
  it("fails if a boon's line leaves out a target or joins the names badly", () => {
    const boon = (targetIds: string[]): ResolvedAction => ({ kind: "boon", casterId: "ogre", spell: "Bless", castLevel: 1, targetIds });
    expect(describeResolvedAction(boon(["fresco"]), nameOf)).toBe("Ogre casts Bless on Fresco.");
    expect(describeResolvedAction(boon(["fresco", "ogre"]), nameOf)).toBe("Ogre casts Bless on Fresco and Ogre.");
    expect(describeResolvedAction(boon(["fresco", "ogre", "fresco"]), nameOf)).toBe("Ogre casts Bless on Fresco, Ogre and Fresco.");
  });

  // Heal ends conditions and leaves "diseases" to the table; Mass Heal shares a pool. Bug caught: a line that says only hit points, so the table never learns a
  // condition came off or that the diseases are theirs to rule.
  it("fails if a heal's line leaves out the conditions it ended, the diseases left to the table, or that the amount is a pool", () => {
    const heal = (over: Partial<Extract<ResolvedAction, { kind: "heal" }>>): ResolvedAction => ({
      kind: "heal", casterId: "ogre", spell: "Heal", castLevel: 6, rolled: 70, targets: [{ targetId: "fresco", regained: 70, revived: false, unaffected: false, ended: ["Blinded", "Deafened"] }], ...over,
    });
    expect(describeResolvedAction(heal({ leftToTable: ["diseases"] }), nameOf)).toBe("Ogre casts Heal (70 rolled): Fresco regains 70 hit points, and is no longer Blinded or Deafened. The table rules on diseases.");
    expect(describeResolvedAction(heal({ spell: "Mass Heal", rolled: 700, pool: true, targets: [{ targetId: "fresco", regained: 20, revived: false, unaffected: false }] }), nameOf)).toBe("Ogre casts Mass Heal (700 hit points to share): Fresco regains 20 hit points.");
    // Power Word Heal rolls nothing: the line must not say "0 rolled".
    expect(describeResolvedAction(heal({ spell: "Power Word Heal", castLevel: 9, rolled: 0, full: true, targets: [{ targetId: "fresco", regained: 33, revived: false, unaffected: false }] }), nameOf)).toBe("Ogre casts Power Word Heal (all hit points): Fresco regains 33 hit points.");
  });
});

describe("describeResolvedAction: a counter", () => {
  const nameOf = (id: string) => ({ mage: "Mage", cleric: "Cleric" })[id] ?? id;
  const countered = (over: Partial<Extract<ResolvedAction, { kind: "countered" }>>): ResolvedAction => ({
    kind: "countered", casterId: "cleric", spell: "Hold Person", castLevel: 2, counterId: "mage", counterSpell: "Counterspell", stopped: true, ...over,
  });

  // Bug caught: a failed counter worded as a success, or the check's numbers left out (a DM could not tell why the spell went on).
  it("says who countered what, and the numbers of a check that failed", () => {
    expect(describeResolvedAction(countered({}), nameOf)).toBe("Mage counters Cleric's Hold Person.");
    expect(describeResolvedAction(countered({ spell: "Fireball", castLevel: 5, check: { total: 12, dc: 15 }, stopped: false }), nameOf))
      .toBe("Mage tries to counter Cleric's Fireball (check 12 against DC 15) and fails.");
    expect(describeResolvedAction(countered({ spell: "Fireball", castLevel: 5, check: { total: 17, dc: 15 } }), nameOf))
      .toBe("Mage counters Cleric's Fireball (check 17 against DC 15).");
  });

  // Bug caught: the 2024 save read as the counterer's roll, or its outcome inverted.
  it("says whose Constitution save it was and how it went", () => {
    expect(describeResolvedAction(countered({ spell: "Fireball", save: { total: 9, dc: 14 } }), nameOf))
      .toBe("Mage counters Cleric's Fireball: Cleric fails a Constitution save (9 against DC 14).");
    expect(describeResolvedAction(countered({ spell: "Fireball", save: { total: 16, dc: 14 }, stopped: false }), nameOf))
      .toBe("Mage tries to counter Cleric's Fireball, but Cleric makes a Constitution save (16 against DC 14).");
  });
});
