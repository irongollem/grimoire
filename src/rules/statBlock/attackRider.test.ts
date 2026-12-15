import { describe, expect, it } from "vitest";
import { attackRiderLines } from "./attackRider";
import { parseActionProse } from "./parseAction";
import type { StatBlockEntry } from "../../types/statBlock.types.ts";

function entryOf(description: string, name = "Bite"): StatBlockEntry {
  return { name, description, structured: parseActionProse({ name, description }, { list: "actions", siblings: [] }) };
}

describe("attackRiderLines", () => {
  it("is empty when nothing follows the damage (the preamble must not come back)", () => {
    const e = entryOf("Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 5 (1d4 + 3) piercing damage.");
    expect(attackRiderLines(e)).toEqual([]);
  });

  it("keeps a trailing effect, one sentence per line, with ft. not read as a break", () => {
    const e = entryOf(
      "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage, and the target is poisoned for 1 minute. It can end this effect with a DC 12 check at 10 ft. away.",
    );
    expect(attackRiderLines(e)).toEqual([
      "and the target is poisoned for 1 minute.",
      "It can end this effect with a DC 12 check at 10 ft. away.",
    ]);
  });

  it("keeps the effect of a hit with no damage of its own", () => {
    const e = entryOf("Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: The target is grappled (escape DC 12). Until this grapple ends, it is restrained.");
    expect(attackRiderLines(e)).toEqual(["The target is grappled (escape DC 12).", "Until this grapple ends, it is restrained."]);
  });

  it("reads the 2024 'Melee Attack Roll:' format", () => {
    const e = entryOf("Melee Attack Roll: +6 to hit, reach 5 ft. Hit: 7 (1d8 + 3) slashing damage. The target has the Prone condition.");
    expect(attackRiderLines(e)).toEqual(["The target has the Prone condition."]);
  });

  it("keeps the versatile alternative after the damage", () => {
    const e = entryOf("Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage, or 6 (1d8 + 2) slashing damage if used with two hands.");
    expect(attackRiderLines(e)).toEqual(["or 6 (1d8 + 2) slashing damage if used with two hands."]);
  });

  it("reads a tiptap JSON description and strips emphasis marks", () => {
    const description = JSON.stringify({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Melee Weapon Attack:", marks: [{ type: "italic" }] }, { type: "text", text: " +5 to hit, reach 5 ft., one creature. " }, { type: "text", text: "Hit:", marks: [{ type: "bold" }] }, { type: "text", text: " 5 (1d4 + 3) piercing damage. The target is frightened." }] },
      ],
    });
    expect(attackRiderLines(entryOf(description))).toEqual(["The target is frightened."]);
  });

  it("is null for a save-only entry so its prose stays whole", () => {
    const e = entryOf("The dragon exhales fire. Each creature in a 15-foot cone must make a DC 13 Dexterity saving throw, taking 24 (7d6) fire damage on a failed save.", "Fire Breath");
    expect(e.structured.kind).toBe("save");
    expect(attackRiderLines(e)).toBeNull();
  });

  it("is null when text precedes the attack header (the lead-in would be lost)", () => {
    const e = entryOf("The wolf lunges. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.");
    expect(attackRiderLines(e)).toBeNull();
  });

  it("is null for an attack the parser cannot read in full", () => {
    const e = entryOf("Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) necrotic or radiant damage.");
    expect(attackRiderLines(e)).toBeNull();
  });
});
