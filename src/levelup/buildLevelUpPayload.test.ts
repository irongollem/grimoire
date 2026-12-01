import { describe, it, expect } from "vitest";
import type { LevelChoiceEntry } from "@/types/party.types";
import { buildLevelUpPayload, type BuildLevelUpPayloadInput } from "./buildLevelUpPayload";
import { spellRequirementArgsFor } from "./useLevelUpSpellRequirements";
import type { PartyMember } from "@/types/party.types";
import type { ResolvedPicks } from "./levelPicks";

const noPicks: ResolvedPicks = {
  record: { choices: {}, abilityIncreases: {}, feats: [], swaps: {} },
  skills: {},
  masteries: { added: [], removed: [] },
};

/** A level whose only choice was an ability increase, already capped by the resolver. */
const increase = (abilityIncreases: ResolvedPicks["record"]["abilityIncreases"]): ResolvedPicks => ({
  ...noPicks,
  record: { ...noPicks.record, abilityIncreases },
});

function member(overrides: Partial<PartyMember> = {}): PartyMember {
  return {
    id: "m1",
    max_hp: 20,
    current_hp: 20,
    str: 10, dex: 12, con: 14, int: 8, wis: 13, cha: 11,
    spell_slots: [],
    class_resources: {},
    class_choices: {},
    level_choices: {},
    skill_proficiencies: {},
    weapon_masteries: [],
    tool_proficiencies: [],
    languages: [],
    ...overrides,
  } as unknown as PartyMember;
}

function baseInput(overrides: Partial<BuildLevelUpPayloadInput> = {}): BuildLevelUpPayloadInput {
  return {
    member: member(),
    nextLevel: 4,
    hpGain: 6,
    newHitDiceCount: 4,
    postLevelupSpellSlots: [],
    needsSubclassChoice: false,
    picks: noPicks,
    classResources: {},
    isAddingNewClass: false,
    newClassProficiencyGrants: [],
    memberClass: "Ranger",
    chosenExistingEntry: { id: "cc1", levels: 3, class_definition_id: "def-existing", subclass_name: "Beast Master", is_primary: true },
    existingClassOptions: [{ id: "cc1", class_name: "Ranger", levels: 3, is_primary: true }],
    subclassInput: "",
    selectedSpellIds: new Set(),
    selectedCantripIds: new Set(),
    newClassName: "",
    newClassDefinitionId: null,
    newClassDefinitionKind: null,
    subclassDefinitionId: null,
    subclassVariant: null,
    existingSpellIds: new Set(),
    featureGrants: [],
    featureSpells: { due: [], values: {}, isFeat: () => false, classHasSpellcasting: false },
    hpMaxRise: 0,
    firstClass: null,
    ...overrides,
  };
}

describe("buildLevelUpPayload", () => {
  it("sets core party_members fields and always records level_choices", () => {
    const { memberUpdate } = buildLevelUpPayload(baseInput());
    // `level` is derived by the database; sending it would fail the write (the column does not exist).
    expect(memberUpdate).not.toHaveProperty("level");
    // Derived by the database from the class rows, never sent.
    expect(memberUpdate).not.toHaveProperty("proficiency_bonus");
    expect(memberUpdate.max_hp).toBe(26); // 20 + 6
    expect(memberUpdate.current_hp).toBe(26);
    expect(memberUpdate.hit_dice_remaining).toBe(4);
    // level_choices is folded into the single atomic update, keyed by new level.
    expect(memberUpdate.level_choices).toMatchObject({
      4: { class_name: "Ranger", is_new_class: false, hp_gained: 6 },
    });
  });

  it("spends a held level: keys level_choices by the spent ordinal and leaves the level to the database", () => {
    // Level 5 with 2 unspent: three levels sit on class rows, so this pass spends the fourth.
    const { memberUpdate, classOp } = buildLevelUpPayload(
      baseInput({ member: member({ level: 5, unspent_levels: 2 } as unknown as Partial<PartyMember>), nextLevel: 4 }),
    );
    expect(memberUpdate).not.toHaveProperty("level");
    expect(Object.keys(memberUpdate.level_choices as object)).toEqual(["4"]);
    expect(classOp).toEqual({ op: "update", id: "cc1", levels: 4 });
  });

  it("keeps the slots already spent when the new slot table is written", () => {
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({
        member: member({ spell_slots: [{ level: 1, total: 3, used: 2 }] } as unknown as Partial<PartyMember>),
        postLevelupSpellSlots: [{ level: 1, total: 4 }, { level: 2, total: 2 }] as unknown as BuildLevelUpPayloadInput["postLevelupSpellSlots"],
      }),
    );
    expect(memberUpdate.spell_slots).toEqual([
      { level: 1, total: 4, used: 2 },
      { level: 2, total: 2, used: 0 },
    ]);
  });

  it("bumps the existing class entry by one level (classOp update)", () => {
    const { classOp } = buildLevelUpPayload(baseInput());
    expect(classOp).toEqual({ op: "update", id: "cc1", levels: 4 });
  });

  it("adds a new class entry when multiclassing (classOp add)", () => {
    const { classOp } = buildLevelUpPayload(
      baseInput({
        isAddingNewClass: true,
        newClassName: "Wizard",
        newClassDefinitionId: "wiz-def",
        newClassDefinitionKind: "system",
        chosenExistingEntry: null,
        // one existing class → new entry is non-primary, sort_order after it
        existingClassOptions: [{ id: "cc1", class_name: "Ranger", levels: 3, is_primary: true }],
      }),
    );
    expect(classOp).toEqual({
      op: "add",
      class_name: "Wizard",
      class_definition_id: "wiz-def",
      class_definition_kind: "system",
      subclass_definition_id: null,
      subclass_name: null,
      levels: 1,
      is_primary: false,
      hit_dice_used: 0,
      sort_order: 1,
    });
  });

  it("keeps the subclass taken together with a new class, name and id both", () => {
    const { classOp } = buildLevelUpPayload(
      baseInput({
        isAddingNewClass: true,
        needsSubclassChoice: true,
        subclassInput: "Life Domain",
        subclassDefinitionId: "life-def",
        newClassName: "Cleric",
        newClassDefinitionId: "cleric-def",
        newClassDefinitionKind: "system",
        chosenExistingEntry: null,
        existingClassOptions: [],
      }),
    );
    expect(classOp).toMatchObject({
      op: "add",
      subclass_name: "Life Domain",
      subclass_definition_id: "life-def",
    });
  });

  it("sends no subclass on a new class when none is due", () => {
    const { classOp } = buildLevelUpPayload(
      baseInput({
        isAddingNewClass: true,
        subclassInput: "Life Domain",
        subclassDefinitionId: "life-def",
        newClassName: "Cleric",
        newClassDefinitionId: "cleric-def",
        newClassDefinitionKind: "system",
        chosenExistingEntry: null,
        existingClassOptions: [],
      }),
    );
    expect(classOp).toMatchObject({ subclass_name: null, subclass_definition_id: null });
  });

  it("applies the capped ability increases and keeps them in the level's record", () => {
    const { memberUpdate } = buildLevelUpPayload(baseInput({ picks: increase({ dex: 2 }) }));
    expect(memberUpdate.dex).toBe(14); // 12 + 2
    expect((memberUpdate.level_choices as Record<number, unknown>)[4]).toMatchObject({
      record: { abilityIncreases: { dex: 2 } },
    });
  });

  // Bug: a level that Tough or Dwarven Toughness gave +2 maximum left the character two points short of full, or the +2 was written into the stored max.
  it("raises current hit points by what the features add to the maximum, and leaves the stored maximum to the hit dice", () => {
    const { memberUpdate } = buildLevelUpPayload(baseInput({ hpMaxRise: 2 }));
    expect(memberUpdate.max_hp).toBe(26); // 20 + 6: the stored number only
    expect(memberUpdate.current_hp).toBe(28); // 20 + 6 + 2
  });

  it("retroactively raises max HP when a CON ASI bumps the modifier", () => {
    // con 14 (+2) → 16 (+3): +1 mod × total level 4 = +4 on top of the +6 hpGain
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({ picks: increase({ con: 2 }) }),
    );
    expect(memberUpdate.con).toBe(16);
    expect(memberUpdate.max_hp).toBe(30); // 20 + 6 hpGain + 4 retro
    expect(memberUpdate.current_hp).toBe(30);
    // Bug caught (#1309): the record held the roll alone, so taking the level back left the retro HP on the sheet.
    const entry = (memberUpdate.level_choices as Record<number, LevelChoiceEntry>)[4];
    expect(entry.hp_gained).toBe(10);
  });

  // PHB 2014 "Ability Scores and Modifiers": the modifier is (score - 10) / 2 rounded down, so 9 is -1 and 11 is 0.
  it("rounds a negative Constitution modifier down when a CON increase lifts it", () => {
    // con 9 (-1) -> 11 (0): +1 mod x total level 4 = +4 on top of the +6 hpGain
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({ member: member({ con: 9 }), picks: increase({ con: 2 }) }),
    );
    expect(memberUpdate.max_hp).toBe(30);
  });

  it("adds no retro HP for a non-CON ASI", () => {
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({ picks: increase({ dex: 2 }) }),
    );
    expect(memberUpdate.max_hp).toBe(26); // 20 + 6, no retro
  });

  it("writes a subclass on the class row as a name and definition pair, never on the member", () => {
    const { classOp, memberUpdate } = buildLevelUpPayload(
      baseInput({
        needsSubclassChoice: true,
        subclassInput: "Beast Master",
        subclassDefinitionId: "bm-def",
        chosenExistingEntry: { id: "cc1", levels: 2, class_definition_id: "def-existing", subclass_name: null, is_primary: true },
      }),
    );
    expect(classOp).toMatchObject({ subclass_name: "Beast Master", subclass_definition_id: "bm-def" });
    // `party_members.subclass` is the database's mirror; the client never writes it.
    expect(memberUpdate.subclass).toBeUndefined();
  });

  it("does not send a subclass name without its definition", () => {
    const { classOp, memberUpdate } = buildLevelUpPayload(
      baseInput({
        needsSubclassChoice: true,
        subclassInput: "Beast Master",
        chosenExistingEntry: { id: "cc1", levels: 2, class_definition_id: "def-existing", subclass_name: null, is_primary: true },
      }),
    );
    expect(classOp).toEqual({ op: "update", id: "cc1", levels: 3 });
    // Nor does the name leak into the choice records, where it would outlive no definition.
    const classChoices = memberUpdate.class_choices as { subclass?: string } | undefined;
    const levelChoices = memberUpdate.level_choices as Record<number, { subclass?: string }>;
    expect(classChoices?.subclass).toBeUndefined();
    expect(levelChoices[4].subclass).toBeUndefined();
  });

  it("adds a classless character's first class at level 1, however many levels it holds", () => {
    const { classOp, memberUpdate } = buildLevelUpPayload(
      baseInput({
        member: member({ level: 4, unspent_levels: 4 } as unknown as Partial<PartyMember>),
        nextLevel: 1,
        isAddingNewClass: true,
        newClassName: "Fighter",
        newClassDefinitionId: "fighter-def",
        newClassDefinitionKind: "system",
        memberClass: "Fighter",
        chosenExistingEntry: null,
        existingClassOptions: [],
      }),
    );
    expect(classOp).toEqual({
      op: "add",
      class_name: "Fighter",
      class_definition_id: "fighter-def",
      class_definition_kind: "system",
      subclass_name: null,
      subclass_definition_id: null,
      levels: 1,
      is_primary: true,
      hit_dice_used: 0,
      sort_order: 0,
    });
    expect(memberUpdate).not.toHaveProperty("level");
    expect(Object.keys(memberUpdate.level_choices as object)).toEqual(["1"]);
  });

  it("refuses to add a class that resolved to no definition", () => {
    expect(() =>
      buildLevelUpPayload(
        baseInput({
          isAddingNewClass: true,
          newClassName: "Fighter",
          chosenExistingEntry: null,
          existingClassOptions: [],
        }),
      ),
    ).toThrow("Pick the class");
  });

  it("emits the picked spells and never writes the subclass's grants itself", () => {
    const { spellRows } = buildLevelUpPayload(
      baseInput({
        selectedSpellIds: new Set(["srd_hunters_mark"]),
        selectedCantripIds: new Set(["srd_light"]),
        existingSpellIds: new Set(["srd_already_known"]),
      }),
    );
    expect(spellRows).toContainEqual({ spell_id: "srd_hunters_mark", is_prepared: false });
    expect(spellRows).toContainEqual({ spell_id: "srd_light", is_prepared: false });
    // The server derives the subclass's always-prepared rows from the class row.
    expect(spellRows.some((r) => r.always_prepared)).toBe(false);
  });

  it("puts the picked subclass option in the class op, and omits it otherwise", () => {
    expect(buildLevelUpPayload(baseInput({ subclassVariant: "Forest" })).classOp)
      .toMatchObject({ op: "update", subclass_variant: "Forest" });
    expect(buildLevelUpPayload(baseInput()).classOp).not.toHaveProperty("subclass_variant");
  });

  // Bug caught (#1309): a variant outlived the level that chose it, because the level did not record it.
  it("records the subclass option chosen at this level, so a de-level clears it", () => {
    const withVariant = buildLevelUpPayload(baseInput({ subclassVariant: "Forest" })).memberUpdate.level_choices as Record<number, LevelChoiceEntry>;
    expect(withVariant[4].subclass_variant).toBe("Forest");
    const without = buildLevelUpPayload(baseInput()).memberUpdate.level_choices as Record<number, LevelChoiceEntry>;
    expect(without[4]).not.toHaveProperty("subclass_variant");
  });

  it("never writes the subclass into class_choices; the class row is its home", () => {
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({
        needsSubclassChoice: true,
        subclassInput: "Beast Master",
        subclassDefinitionId: "bm-def",
        chosenExistingEntry: { id: "cc1", levels: 2, class_definition_id: "def-existing", subclass_name: null, is_primary: true },
      }),
    );
    expect(memberUpdate.class_choices).toBeUndefined();
  });

  it("does not touch ability scores or class_choices on a plain level with no picks", () => {
    const { memberUpdate } = buildLevelUpPayload(baseInput());
    expect(memberUpdate.class_choices).toBeUndefined();
    expect(memberUpdate.str).toBeUndefined();
    expect(memberUpdate.subclass).toBeUndefined();
  });

  it("applies feature grants: skill, tool and language, recorded for a de-level; held ones are not re-recorded", () => {
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({
        member: member({
          skill_proficiencies: { stealth: "expertise" },
          tool_proficiencies: ["Thieves' Tools"],
          languages: ["Common"],
        }),
        featureGrants: [{ skills: ["stealth", "nature"], tools: ["thieves' tools", "Herbalism Kit"], languages: ["Elvish", "common"] }],
      }),
    );
    expect(memberUpdate.skill_proficiencies).toEqual({ stealth: "expertise", nature: "proficient" });
    expect(memberUpdate.tool_proficiencies).toEqual(["Thieves' Tools", "Herbalism Kit"]);
    expect(memberUpdate.languages).toEqual(["Common", "Elvish"]);
    const entry = (memberUpdate.level_choices as Record<number, { skills: unknown; granted_profs?: unknown }>)[4];
    expect(entry.skills).toEqual({ nature: { from: null, to: "proficient" } });
    expect(entry.granted_profs).toEqual({ tools: ["Herbalism Kit"], languages: ["Elvish"] });
  });

  it("sends neither tools nor languages when a grant adds nothing", () => {
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({ member: member({ languages: ["Common"] }), featureGrants: [{ languages: ["Common"] }] }),
    );
    expect(memberUpdate).not.toHaveProperty("languages");
    expect(memberUpdate).not.toHaveProperty("tool_proficiencies");
  });

  // PHB 2014 "Eldritch Invocations": Armor of Shadows casts Mage Armor at will; Agonizing Blast grants no spell.
  it("adds the at-will spell an invocation grants, and nothing for one that grants none", () => {
    const { spellRows } = buildLevelUpPayload(
      baseInput({
        picks: { ...noPicks, record: { ...noPicks.record, choices: { eldritch_invocations: { added: ["Armor of Shadows", "Agonizing Blast"], removed: [] } } } },
      }),
    );
    expect(spellRows).toEqual([
      expect.objectContaining({ spell_id: "srd_srd_mage_armor", source_label: "Invocation: Armor of Shadows", uses_per_day: null, resets_on: null }),
    ]);
  });

  // Bug caught (#1309): an invocation's spell stayed on the sheet after its level was taken back, unrecorded.
  it("records the spell an invocation added with the level, unless the sheet already held it", () => {
    const pick = { ...noPicks, record: { ...noPicks.record, choices: { eldritch_invocations: { added: ["Armor of Shadows"], removed: [] } } } };
    const fresh = buildLevelUpPayload(baseInput({ picks: pick })).memberUpdate.level_choices as Record<number, LevelChoiceEntry>;
    expect(fresh[4].feature_spells).toEqual(["srd_srd_mage_armor"]);
    const held = buildLevelUpPayload(baseInput({ picks: pick, existingSpellIds: new Set(["srd_srd_mage_armor"]) })).memberUpdate.level_choices as Record<number, LevelChoiceEntry>;
    expect(held[4]).not.toHaveProperty("feature_spells");
  });

  it("records the subclass taken at this level in its level_choices entry", () => {
    const { memberUpdate } = buildLevelUpPayload(
      baseInput({
        needsSubclassChoice: true,
        subclassInput: "Beast Master",
        subclassDefinitionId: "bm-def",
        chosenExistingEntry: { id: "cc1", levels: 2, class_definition_id: "def-existing", subclass_name: null, is_primary: true },
      }),
    );
    expect((memberUpdate.level_choices as Record<number, { subclass?: string }>)[4].subclass).toBe("Beast Master");
  });

  it("does not add a feature's spell pick that an invocation granted this level", () => {
    const due = [
      {
        featureId: "f1", featureName: "Pact Boon", picks: 1, replaceAllowed: false, existing: [],
        choice: { key: "extra", label: "Spell", amount: 1, pick: { kind: "spell", lists: ["Warlock"], level: 1, free_cast: false } },
      },
    ] as unknown as BuildLevelUpPayloadInput["featureSpells"]["due"];
    const { spellRows } = buildLevelUpPayload(
      baseInput({
        picks: { ...noPicks, record: { ...noPicks.record, choices: { eldritch_invocations: { added: ["Armor of Shadows"], removed: [] } } } },
        featureSpells: {
          due,
          values: { "f1:extra": { picks: ["srd_srd_mage_armor"], replace: null, asi: null, ability: { primary: null, secondary: null } } },
          isFeat: () => false,
          classHasSpellcasting: true,
        },
      }),
    );
    expect(spellRows.filter((r) => r.spell_id === "srd_srd_mage_armor")).toHaveLength(1);
  });

  it("turns a feature's spell pick into a row and records it in the entry", () => {
    const due = [
      {
        featureId: "f1", featureName: "Divine Magic", picks: 1, replaceAllowed: false, existing: [],
        choice: { key: "extra", label: "Spell", amount: 1, pick: { kind: "spell", lists: ["Cleric"], level: 0, free_cast: false } },
      },
    ] as unknown as BuildLevelUpPayloadInput["featureSpells"]["due"];
    const { spellRows, memberUpdate } = buildLevelUpPayload(
      baseInput({
        featureSpells: {
          due,
          values: { "f1:extra": { picks: ["srd_guidance"], replace: null, asi: null, ability: { primary: null, secondary: null } } },
          isFeat: () => false,
          classHasSpellcasting: true,
        },
      }),
    );
    expect(spellRows).toContainEqual({ spell_id: "srd_guidance", is_prepared: true, always_prepared: true });
    const entry = (memberUpdate.level_choices as Record<number, { feature_spells?: string[] }>)[4];
    expect(entry.feature_spells).toEqual(["srd_guidance"]);
  });
});

// #1287: the wizard asks the server how many spells this level takes, and apply_level_up works the same question out
// from the payload's class op. If the two derive different arguments, the wizard asks about one level and is refused
// on another, which is the reported bug again. This restates what the SQL reads from the op (20261127201203) and
// holds the wizard's arguments to it.
describe("the wizard asks about the level the payload sends", () => {
  const heldRow = { class_definition_kind: "system" as const, class_definition_id: "def-existing", subclass_definition_id: "sub-held" };

  /** What apply_level_up passes to required_level_up_spell_choices for this payload. */
  function serverArgs(input: BuildLevelUpPayloadInput) {
    const op = buildLevelUpPayload(input).classOp;
    if (!op) throw new Error("no class op");
    if (op.op === "add") {
      return {
        className: op.class_name, newClassLevel: op.levels,
        definitionKind: op.class_definition_kind, definitionId: op.class_definition_id,
        subclassDefinitionId: op.subclass_definition_id,
      };
    }
    return {
      className: input.memberClass, newClassLevel: op.levels,
      definitionKind: heldRow.class_definition_kind, definitionId: heldRow.class_definition_id,
      subclassDefinitionId: "subclass_name" in op ? (op.subclass_definition_id ?? null) : heldRow.subclass_definition_id,
    };
  }

  /** What the wizard passes, from the same inputs (LevelUpWizard.vue, useLevelUpClassSelection.ts). */
  function wizardArgs(input: BuildLevelUpPayloadInput) {
    const adding = input.isAddingNewClass;
    const { memberId: _memberId, ...args } = spellRequirementArgsFor({
      memberId: input.member.id,
      isAddingNewClass: adding,
      className: adding ? input.newClassName : input.memberClass,
      levelInChosenClass: adding
        ? 1
        : (input.chosenExistingEntry?.levels ?? 0) + 1,
      newClass: input.newClassDefinitionId && input.newClassDefinitionKind
        ? { kind: input.newClassDefinitionKind, id: input.newClassDefinitionId }
        : null,
      existingRow: input.chosenExistingEntry ? heldRow : null,
      subclassBeingChosen: input.needsSubclassChoice && !!input.subclassInput.trim() && !!input.subclassDefinitionId,
      chosenSubclassDefinitionId: input.subclassDefinitionId ?? "",
    });
    return args;
  }

  const cases: [string, Partial<BuildLevelUpPayloadInput>][] = [
    ["a further level in a held class", {}],
    ["a held class choosing its subclass now", { needsSubclassChoice: true, subclassInput: "Hunter", subclassDefinitionId: "sub-new" }],
    ["a subclass step with nothing chosen", { needsSubclassChoice: true, subclassInput: "", subclassDefinitionId: null }],
    ["a second class, while a held row is still selected", {
      isAddingNewClass: true, newClassName: "Wizard", newClassDefinitionId: "def-wizard", newClassDefinitionKind: "system",
    }],
    ["a second class with its subclass", {
      isAddingNewClass: true, newClassName: "Cleric", newClassDefinitionId: "def-cleric", newClassDefinitionKind: "system",
      needsSubclassChoice: true, subclassInput: "Life Domain", subclassDefinitionId: "sub-life",
    }],
    ["a classless character's first class", {
      isAddingNewClass: true, newClassName: "Cleric", newClassDefinitionId: "def-cleric", newClassDefinitionKind: "system",
      existingClassOptions: [], chosenExistingEntry: null,
    }],
  ];

  it.each(cases)("%s", (_name, overrides) => {
    const input = baseInput(overrides);
    expect(wizardArgs(input)).toEqual(serverArgs(input));
  });
});

describe("a first class", () => {
  // A classless character: 8 max HP, no saves, one level banked.
  const classless = member({
    max_hp: 8, current_hp: 8, con: 14, saving_throw_proficiencies: ["wis"], skill_proficiencies: { perception: "proficient" },
  });
  const firstClassInput = (overrides: Partial<BuildLevelUpPayloadInput> = {}) => baseInput({
    member: classless, nextLevel: 1, hpGain: 12 - 8, isAddingNewClass: true, memberClass: "Fighter",
    chosenExistingEntry: null, existingClassOptions: [], newClassName: "Fighter", newClassDefinitionId: "fighter-def",
    newClassDefinitionKind: "system",
    firstClass: { savingThrows: ["Strength", "Wisdom"], skillPicks: ["athletics", "history"] },
    ...overrides,
  });

  // Bug caught (#1309): a classless character taking Fighter got no saving throws, because nothing in the level-up
  // wrote them. It gets the definition's, minus any it already held, and the level records exactly the added ones.
  it("applies the definition's saves the character lacks and records exactly those", () => {
    const { memberUpdate } = buildLevelUpPayload(firstClassInput());
    expect(memberUpdate.saving_throw_proficiencies).toEqual(["wis", "str"]);
    expect((memberUpdate.level_choices as Record<number, { saves?: string[] }>)[1].saves).toEqual(["str"]);
  });

  // Bug caught (#1309): a later class's level handed out saving throws (5e gives them to the first class only).
  it("gives a multiclass level no saves", () => {
    const { memberUpdate } = buildLevelUpPayload(baseInput({ firstClass: null }));
    expect(memberUpdate).not.toHaveProperty("saving_throw_proficiencies");
    expect((memberUpdate.level_choices as Record<number, { saves?: string[] }>)[4].saves).toBeUndefined();
  });

  // Bug caught (#1309): the picks were applied but not recorded, so a de-level left the class's skills behind.
  it("applies the skill picks and records them as proficient from nothing", () => {
    const { memberUpdate } = buildLevelUpPayload(firstClassInput());
    expect(memberUpdate.skill_proficiencies).toEqual({ perception: "proficient", athletics: "proficient", history: "proficient" });
    const entry = (memberUpdate.level_choices as Record<number, { skills: Record<string, unknown> }>)[1];
    expect(entry.skills).toEqual({ athletics: { from: null, to: "proficient" }, history: { from: null, to: "proficient" } });
  });

  // Bug caught (#1309): the HP recorded was the roll, not the change from the classless 8, so taking the level back
  // landed on 8 minus the roll. hp_gained is new max (d10 + CON 2 = 12) minus 8.
  it("records the change from the classless max HP so the de-level lands on it", () => {
    const { memberUpdate } = buildLevelUpPayload(firstClassInput());
    expect(memberUpdate.max_hp).toBe(12);
    expect((memberUpdate.level_choices as Record<number, { hp_gained: number }>)[1].hp_gained).toBe(4);
  });

  // Bug caught (#1309): a first class whose hit die is smaller than 8 + CON drove current HP below zero.
  it("never leaves current HP below zero when the first class's maximum is under the classless 8", () => {
    const { memberUpdate } = buildLevelUpPayload(firstClassInput({
      member: member({ max_hp: 8, current_hp: 2, con: 6, saving_throw_proficiencies: [] }), hpGain: 4 - 8,
    }));
    expect(memberUpdate.current_hp).toBe(0);
  });
});
