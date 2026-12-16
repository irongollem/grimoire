import { describe, expect, it } from "vitest";
import { encounterPayload, lineToRich, locationPayload, notePayload, npcPayload, questPayload } from "./quickCreatePayloads";

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("quick create payloads", () => {
  it("fails if a quest's line is filed in summary, which players read", () => {
    const quest = questPayload("The mill", "the miller is the culprit", null);
    expect(quest.summary).toBeNull();
    expect(JSON.parse(quest.dm_content ?? "null")).toEqual(doc("the miller is the culprit"));
  });

  it("fails if a note's line leaves content or the note starts out revealed", () => {
    const note = notePayload("Recap", "the bridge fell");
    expect(JSON.parse(note.content ?? "null")).toEqual(doc("the bridge fell"));
    expect(note.audience).toBe("nobody");
  });

  it("fails if a location's line leaves notes for a field players read, or the place starts out revealed", () => {
    const location = locationPayload("Cellar", "the cult meets here", null);
    expect(JSON.parse(location.notes ?? "null")).toEqual(doc("the cult meets here"));
    expect(location.description).toBeUndefined();
    expect(location.player_summary).toBeUndefined();
    expect(location.audience).toBe("nobody");
  });

  it("fails if a blank line is stored as an empty document, which TipTap refuses", () => {
    expect(lineToRich("   ")).toBeNull();
  });

  it("fails if an NPC's line is dropped or filed in a description players can be shown", () => {
    const npc = npcPayload("Ada", "owes the party money", null);
    expect(JSON.parse(npc.notes ?? "null")).toEqual(doc("owes the party money"));
    expect(npc.appearance).toBeUndefined();
    expect(npc.personality).toBeUndefined();
    expect(npc.backstory).toBeUndefined();
  });

  it("fails if an encounter's line is not the rich description its editor reads", () => {
    const encounter = encounterPayload("Ambush", "four <goblins>", null);
    expect(JSON.parse(encounter.description ?? "null")).toEqual(doc("four <goblins>"));
  });

  it("fails if a jotted NPC starts out revealed to players", () => {
    expect(npcPayload("Ada", "", null)).toMatchObject({ audience: "nobody", notes: null });
  });
});
