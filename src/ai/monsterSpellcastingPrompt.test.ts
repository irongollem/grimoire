import { describe, expect, it } from "vitest";
import { MONSTER_SPELLCASTING_PROMPT } from "./monsterSpellcastingPrompt";

describe("MONSTER_SPELLCASTING_PROMPT", () => {
  // Bug caught: the instruction losing its keys or the no-ids rule, so spells went back to prose or invented ids.
  it("asks for spellcasting by name, in its own key, never ids", () => {
    expect(MONSTER_SPELLCASTING_PROMPT).toContain('"stat_block.spellcasting"');
    expect(MONSTER_SPELLCASTING_PROMPT).toContain('"spells": string[]');
    expect(MONSTER_SPELLCASTING_PROMPT).toContain("NOT in \"special_abilities\" or \"actions\"");
    expect(MONSTER_SPELLCASTING_PROMPT).toContain("Never return spell ids");
  });
});
