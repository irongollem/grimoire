import { reasonLabels } from "../systems/dnd5e/engine/reasons.ts";
import { describe, it, expect } from "vitest";
import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import { jackOfAllTrades } from "./skillCheck.ts";
import { characterInitiativeSource, initiativeModifier, initiativeRoll, cannotReactWhileSurprised, losesFirstTurnToSurprise, ownInitiativeModifier } from "@/rules/initiative";
import { NO_JACK, ANY_CHECK, SKILL_CHECK } from "@/test/jackOfAllTrades";
import { characterScores } from "@/rules/armorClass";
import { scoreGear } from "@/test/wornScoreGear";

const form = (beast_dex: number) => ({ beast_dex });

describe("initiativeModifier", () => {
  // PHB 2014 / SRD 5.2 "Initiative": a Dexterity check.
  it("is the DEX modifier alone for a creature that adds nothing", () => {
    expect(initiativeModifier({ dex_mod: 3 })).toBe(3);
  });
  it("uses a 2024 stat block's printed initiative outright, ignoring DEX", () => {
    expect(initiativeModifier({ dex_mod: 0, initiative_bonus: 14 })).toBe(14);
  });
  it("uses a printed initiative of 0, rather than falling back to DEX", () => {
    expect(initiativeModifier({ dex_mod: 5, initiative_bonus: 0 })).toBe(0);
  });
  it("adds what a character adds to DEX (Alert's +5)", () => {
    // #1149: the DM runner rolled a character's plain DEX modifier, so Alert was lost.
    expect(initiativeModifier({ dex_mod: 2, initiative_extra: 5 })).toBe(7);
  });
  it("reads a Wild Shape form's DEX in place of the character's, keeping their extras", () => {
    // PHB 2014 / SRD 5.2 Wild Shape: the beast's DEX replaces yours; class features and feats stay.
    expect(initiativeModifier({ dex_mod: -1, initiative_extra: 5, wildshape: form(14) })).toBe(7);
  });
});

describe("initiativeRoll", () => {
  it("takes the 2024 Exhaustion penalty, initiative being a d20 test", () => {
    // SRD 5.2 Exhaustion: d20 tests drop by 2 times the level.
    const roll = initiativeRoll({ dex_mod: 3, conditions: [{ name: "Exhaustion", level: 2 }] }, "2024");
    expect(roll).toMatchObject({ modifier: -1, mode: "normal", bonus: -4 });
  });
  it("rolls at disadvantage under 2014 Exhaustion, with no penalty", () => {
    // PHB 2014 Exhaustion level 1: disadvantage on ability checks.
    const roll = initiativeRoll({ dex_mod: 3, conditions: [{ name: "Exhaustion", level: 1 }] }, "2014");
    expect(roll).toMatchObject({ modifier: 3, mode: "disadvantage", bonus: 0 });
  });
  it("rolls at disadvantage while Poisoned, in either edition", () => {
    expect(initiativeRoll({ dex_mod: 3, conditions: [{ name: "Poisoned" }] }, "2024").mode).toBe("disadvantage");
  });
});

describe("initiativeRoll through the engine", () => {
  // Bug caught: an item's initiative bonus and advantage never reaching the roll (a Sentinel Shield rolled flat).
  it("adds what worn gear gives, once, beside the bonus baked into initiative_extra", () => {
    const item = (effect: PassiveEffect) => ({ effect, source: { kind: "item" as const, id: "i#0", label: "Sentinel Shield" } });
    const creature = { dex_mod: 1, initiative_extra: 2, conditions: [], features: [], items: [item({ kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 3 }] }), item({ kind: "d20_mode", mode: "advantage", test: { roll: "initiative" } })] };
    expect(initiativeRoll(creature, "2024")).toMatchObject({ modifier: 6, mode: "advantage" });
  });
  // Bug: the DM's mode and the player's pick had no way into an initiative roll, so a picked advantage was lost.
  it("composes the DM's mode and the player's pick with the conditions", () => {
    const poisoned = { dex_mod: 1, conditions: [{ name: "Poisoned" }] };
    expect(initiativeRoll(poisoned, "2024", { dmMode: "advantage" }).mode).toBe("normal");
    expect(initiativeRoll({ dex_mod: 1, conditions: [] }, "2024", { playerMode: "advantage" }).mode).toBe("advantage");
  });
  // Bug: a Poisoned reason that says nothing, so the DM cannot see why initiative rolls twice.
  it("says why: the sources of the mode and of the bonus", () => {
    const roll = initiativeRoll({ dex_mod: 1, conditions: [{ name: "Poisoned" }], surprised: true }, "2024");
    expect(reasonLabels(roll.reasons, roll.mode)).toEqual(["Poisoned", "Surprised"]);
  });
  // Bug: Jack of All Trades counted twice, once baked into initiative_extra when the combatant joined and once more by the roll.
  it("never re-adds what the character baked into initiative_extra: the roll reads conditions only", () => {
    expect(initiativeRoll({ dex_mod: 3, initiative_extra: 1, conditions: [] }, "2014").modifier).toBe(4);
  });
});

describe("initiative with the character's features", () => {
  const bard = { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10, initiative_bonus: 0, proficiency_bonus: 3, wildshape_state: null, conditions: [] };
  const held = (name: string, ...passive: PassiveEffect[]) => jackOfAllTrades([{ feature: { id: name, name }, mechanics: { passive } }], "2024");
  const feral = held("Feral Instinct", { kind: "d20_mode", test: { roll: "initiative" }, mode: "advantage" });

  // Bug: a Barbarian's Feral Instinct never reached initiative, because the roll read conditions only.
  it("a feature's advantage reaches the roll, and says which feature", () => {
    const roll = initiativeRoll(characterInitiativeSource(bard, feral, bard), "2024");
    expect(roll.mode).toBe("advantage");
    expect(reasonLabels(roll.reasons, roll.mode)).toEqual(["Feral Instinct"]);
  });

  // Bug: Alert's +5 counted twice, once baked into initiative_extra when the combatant joined and once more by the roll.
  it("a flat bonus an initiative roll gets from a feature is in the baked extra and not added again", () => {
    const alert = held("Alert", { kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 5 }] });
    const source = characterInitiativeSource(bard, alert, bard);
    expect(source.initiative_extra).toBe(5);
    expect(initiativeModifier(source)).toBe(8);
    expect(initiativeRoll(source, "2024").modifier).toBe(8);
    expect(initiativeRoll(source, "2024").bonus).toBe(5);
  });

  // Bug caught: with a feature in hand the roll kept only the conditions' bonus, so the item's +3 was dropped.
  it("a worn item's bonus lands on top of a baked feature bonus", () => {
    const alert = held("Alert", { kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 5 }] });
    const items = [{ effect: { kind: "d20_bonus" as const, test: { roll: "initiative" as const }, add: [{ kind: "flat" as const, value: 3 }] }, source: { kind: "item" as const, id: "i#0", label: "Sentinel Shield" } }];
    expect(initiativeRoll({ ...characterInitiativeSource(bard, alert, bard), items }, "2024").modifier).toBe(3 + 5 + 3);
  });

  it("the conditions' own bonus still lands on top: Alert and 2024 Exhaustion 1 is +3, not +5 and not -2", () => {
    const alert = held("Alert", { kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 5 }] });
    const source = { ...characterInitiativeSource(bard, alert, bard), conditions: [{ name: "Exhaustion", level: 1 }] };
    expect(initiativeRoll(source, "2024").modifier).toBe(3 + 5 - 2);
  });

  // Dread Ambusher adds the Wisdom modifier: WIS 18 is +4, a worn form leaves Wisdom alone and swaps only Dexterity (+1 for a DEX 12 form).
  // Bug caught: the amount read a neutral 10 and added +0, so the sheet, Hearth and the roll all lost it.
  it("an ability amount on an initiative bonus reads the character's real score, on the sheet and in the roll", () => {
    const stalker = held("Dread Ambusher", { kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "ability", ability: "wis" }] });
    const gloom = { ...bard, wis: 18 };
    expect(characterInitiativeSource(gloom, stalker, gloom).initiative_extra).toBe(4);
    expect(ownInitiativeModifier(gloom, stalker, gloom)).toBe(3 + 4);
    expect(initiativeRoll(characterInitiativeSource(gloom, stalker, gloom), "2024").modifier).toBe(7);
  });
  it("a Wild Shape form's Dexterity replaces the character's in an ability amount, never the other scores", () => {
    const dexterous = held("Quick Study", { kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "ability", ability: "dex" }] });
    const shaped = { ...bard, dex: 10, wildshape_state: { monster_id: "w", beast_name: "Wolf", beast_image_url: null, beast_hp: 11, beast_max_hp: 11, beast_ac: "13", beast_dex: 14 } };
    // The scores in effect carry the form (`characterScores`); the source swaps nothing in again.
    const inForm = characterScores(shaped, { form: { str: 10, dex: 14, con: 10 } });
    expect(characterInitiativeSource(shaped, dexterous, inForm).initiative_extra).toBe(2);
    expect(characterInitiativeSource(shaped, dexterous, shaped).initiative_extra).toBe(0);
  });

  // JoaT 2014 reaches initiative as before; the 2024 skill-only reading does not.
  it("keeps Jack of All Trades exactly: 2014 adds half proficiency, 2024 adds nothing", () => {
    expect(characterInitiativeSource(bard, ANY_CHECK, bard).initiative_extra).toBe(1);
    expect(characterInitiativeSource(bard, SKILL_CHECK, bard).initiative_extra).toBe(0);
    expect(initiativeRoll(characterInitiativeSource(bard, ANY_CHECK, bard), "2014").modifier).toBe(4);
  });
});

describe("characterInitiativeSource", () => {
  const bard = { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10, initiative_bonus: 0, proficiency_bonus: 3, wildshape_state: null, conditions: [] };
  it("adds a 2014 Bard's Jack of All Trades, initiative being a Dexterity check", () => {
    // PHB 2014 Jack of All Trades reaches any ability check: +3 DEX, half of PB 3 rounded down is 1.
    expect(initiativeModifier(characterInitiativeSource(bard, ANY_CHECK, bard))).toBe(4);
  });
  it("leaves a 2024 Bard's initiative alone, since it uses no skill", () => {
    // SRD 5.2 Bard: only a check that uses a skill proficiency the character lacks.
    expect(initiativeModifier(characterInitiativeSource(bard, SKILL_CHECK, bard))).toBe(3);
  });
  it("adds the character's initiative_bonus with Jack of All Trades", () => {
    const bard5 = { ...bard, initiative_bonus: 5 };
    expect(initiativeModifier(characterInitiativeSource(bard5, ANY_CHECK, bard5))).toBe(9);
  });
  it("reads the Dexterity of the scores in effect, a Wild Shape form's included", () => {
    const inForm = characterScores(bard, { form: { str: 10, dex: 10, con: 10 } });
    expect(initiativeModifier(characterInitiativeSource(bard, NO_JACK, inForm))).toBe(0);
  });
  // Bug caught: initiative read the stored Dexterity, so a Gloves of Dexterity changed AC and nothing else.
  it("reads the Dexterity an attuned item sets, not the stored one", () => {
    const gloves = characterScores(bard, { worn: [scoreGear("Gloves of Dexterity", "dex", 20, true)] });
    expect(initiativeModifier(characterInitiativeSource(bard, NO_JACK, gloves))).toBe(5);
    const unattuned = characterScores(bard, { worn: [scoreGear("Gloves of Dexterity", "dex", 20, false)] });
    expect(initiativeModifier(characterInitiativeSource(bard, NO_JACK, unattuned))).toBe(3);
  });
  it("carries the character's conditions", () => {
    const poisoned = { ...bard, conditions: [{ name: "Poisoned" }] };
    expect(initiativeRoll(characterInitiativeSource(poisoned, NO_JACK, poisoned), "2014").mode).toBe("disadvantage");
  });
});

describe("ownInitiativeModifier", () => {
  it("prints the character's own DEX and extras, ignoring a Wild Shape form they happen to wear", () => {
    // A printed sheet is the character, not the beast: DEX 16 (+3), Alert +5, a 2014 Bard 2 at PB 2 adds 1.
    const sheet = { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10, initiative_bonus: 5, proficiency_bonus: 2 };
    expect(ownInitiativeModifier(sheet, ANY_CHECK, sheet)).toBe(9);
  });
});

describe("surprise (SRD 5.2 \"Surprise\"; PHB 2014 ch. 9 \"Surprise\")", () => {
  // Bug: the surprised flag was shown and cleared but never changed a roll or a turn.
  it("rolls initiative with disadvantage under 2024 when surprised, and not otherwise", () => {
    expect(initiativeRoll({ dex_mod: 2, conditions: [], surprised: true }, "2024").mode).toBe("disadvantage");
    expect(initiativeRoll({ dex_mod: 2, conditions: [], surprised: false }, "2024").mode).toBe("normal");
    expect(initiativeRoll({ dex_mod: 2, conditions: [] }, "2024").mode).toBe("normal");
  });
  it("does not touch the 2014 initiative roll: there surprise costs the first turn instead", () => {
    expect(initiativeRoll({ dex_mod: 2, conditions: [], surprised: true }, "2014").mode).toBe("normal");
  });
  it("a surprised 2024 creature that is also Poisoned has one disadvantage, not two", () => {
    expect(initiativeRoll({ dex_mod: 2, conditions: [{ name: "Poisoned" }], surprised: true }, "2024")).toMatchObject({ modifier: 2, mode: "disadvantage" });
  });

  it("loses the first turn under 2014 only: round 1, flagged", () => {
    // PHB 2014: cannot move or take an action on its first turn. Round 1 is the combat's first turn for everyone.
    expect(losesFirstTurnToSurprise({ surprised: true }, "2014", 1)).toBe(true);
    expect(losesFirstTurnToSurprise({ surprised: true }, "2014", 2)).toBe(false);
    expect(losesFirstTurnToSurprise({ surprised: false }, "2014", 1)).toBe(false);
    expect(losesFirstTurnToSurprise({}, "2014", 1)).toBe(false);
  });
  // PHB 2014 ch. 9 "Surprise": no reaction until the first turn ends; the flag is cleared at that moment, so set means withheld.
  it("fails if a surprised 2014 creature may react, or a 2024 one may not", () => {
    expect(cannotReactWhileSurprised({ surprised: true }, "2014")).toBe(true);
    expect(cannotReactWhileSurprised({ surprised: false }, "2014")).toBe(false);
    expect(cannotReactWhileSurprised({}, "2014")).toBe(false);
    expect(cannotReactWhileSurprised({ surprised: true }, "2024")).toBe(false);
  });
  it("loses no turn under 2024, which only costs the Initiative roll", () => {
    expect(losesFirstTurnToSurprise({ surprised: true }, "2024", 1)).toBe(false);
  });
});
