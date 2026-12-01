import { describe, expect, it } from "vitest";
import { GENERATED_ITEM_EFFECT_KINDS, ITEM_RULES_PROMPT, vetGeneratedItemRules } from "./itemRulesPrompt";

const plusOne = { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] };
const plate = { kind: "body", category: "heavy", base: 18, dex: "none" };

describe("ITEM_RULES_PROMPT", () => {
  // Bug caught: the prompt losing a kind or still asking for the retired armor_class string.
  it("names every allowed kind and forbids armor_class", () => {
    for (const kind of GENERATED_ITEM_EFFECT_KINDS) expect(ITEM_RULES_PROMPT).toContain(`"${kind}"`);
    expect(ITEM_RULES_PROMPT).toContain('do NOT return "armor_class"');
  });
});

describe("vetGeneratedItemRules", () => {
  it("keeps a valid armour and a valid effect", () => {
    const out = vetGeneratedItemRules({ armor: plate, effects: [plusOne] });
    expect(out).toEqual({ armor: plate, effects: [plusOne], weapon: null, dropped: [] });
  });

  // Bug caught: one bad effect failing the whole item, or being kept and wearing wrong.
  it("drops an effect that does not parse and keeps the others, with a reason", () => {
    const out = vetGeneratedItemRules({ armor: null, effects: [{ kind: "ac_bonus", add: [] }, plusOne] });
    expect(out.effects).toEqual([plusOne]);
    expect(out.dropped).toHaveLength(1);
    expect(out.dropped[0]).toContain("effects[0]");
  });

  // Bug caught: the generator's subset not enforced, so the model could hand an item a feature-only effect like hp_max.
  it("drops a kind outside the generated subset even when it parses", () => {
    const out = vetGeneratedItemRules({ effects: [{ kind: "hp_max", add: [{ kind: "flat", value: 5 }] }] });
    expect(out.effects).toEqual([]);
    expect(out.dropped[0]).toContain("not one an item may be generated with");
  });

  // Bug caught: a `when` that gates on a toggle or ruleset, which an item cannot satisfy, accepted.
  it("allows when.attuned and refuses other when keys", () => {
    const attuned = { ...plusOne, when: { attuned: true } };
    expect(vetGeneratedItemRules({ effects: [attuned] }).effects).toEqual([attuned]);
    expect(vetGeneratedItemRules({ effects: [{ ...plusOne, when: { toggle: "rage" } }] }).effects).toEqual([]);
    expect(vetGeneratedItemRules({ effects: [{ ...plusOne, when: "always" }] }).effects).toEqual([]);
  });

  // Bug caught: an `against` side letting an item impose a rule on the people rolling against the bearer.
  it("refuses a side on an item effect", () => {
    expect(vetGeneratedItemRules({ effects: [{ ...plusOne, side: "against" }] }).effects).toEqual([]);
  });

  // Bug caught: unreadable armour becoming a half-written row instead of null with a reason.
  it("drops armour that does not parse", () => {
    const out = vetGeneratedItemRules({ armor: { kind: "body", category: "heavy", base: "18" }, effects: [] });
    expect(out.armor).toBeNull();
    expect(out.dropped[0]).toContain("armor.base");
  });

  // Bug caught: a non-list `effects` throwing instead of becoming [].
  it("treats a non-list effects as none", () => {
    const out = vetGeneratedItemRules({ effects: "+1 AC" });
    expect(out.effects).toEqual([]);
    expect(out.dropped).toEqual(["effects: expected a list"]);
  });

  it("treats missing fields as nothing to vet", () => {
    expect(vetGeneratedItemRules({})).toEqual({ armor: null, effects: [], weapon: null, dropped: [] });
  });

  // Bug caught: a generated +1 sword losing its weapon magic, or a malformed one reaching the row.
  it("keeps a valid weapon's magic and drops one that does not parse, with the reason", () => {
    expect(vetGeneratedItemRules({ weapon: { attack: 1, damage: 1, magical: true } }).weapon).toEqual({ attack: 1, damage: 1, magical: true });
    const bad = vetGeneratedItemRules({ weapon: { attack: 40, extra: [{ label: "x", dice: "banana" }] } });
    expect(bad.weapon).toBeNull();
    expect(bad.dropped[0]).toContain("mechanics.weapon.attack");
  });

  // Bug caught: the model never being told `weapon` exists, so a +1 weapon came back as prose only.
  it("tells the model about weapon magic", () => {
    expect(ITEM_RULES_PROMPT).toContain('"weapon"');
  });
});
