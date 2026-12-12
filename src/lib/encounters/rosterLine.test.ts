import { describe, expect, it } from "vitest";
import { rosterLine } from "./rosterLine";

const slot = (monster_id: string | null, count = 1, custom_name: string | null = null) => ({ monster_id, npc_id: null, count, custom_name });
const names: Record<string, string> = { hob: "Working Hobnock", cap: "Bandit Captain" };
const nameOf = (s: { monster_id: string | null; npc_id: string | null }) => names[s.npc_id ?? s.monster_id ?? ""];

describe("rosterLine", () => {
  it("counts creatures across slots rather than listing each slot", () => {
    expect(rosterLine([slot("hob", 2), slot("cap"), slot("hob")], 8, nameOf)).toBe("Working Hobnock ×3, Bandit Captain · 8 heroes");
  });

  it("leaves out a creature it cannot name instead of printing an id or a placeholder", () => {
    expect(rosterLine([slot("gone-id", 2), slot(null), slot("cap")], 1, nameOf)).toBe("Bandit Captain · 1 hero");
  });

  it("uses the name the DM gave a slot, even when the creature behind it is gone", () => {
    expect(rosterLine([slot("gone-id", 1, "Old Grik")], 0, nameOf)).toBe("Old Grik");
  });

  it("names an NPC by its NPC id", () => {
    expect(rosterLine([{ monster_id: null, npc_id: "cap", count: 1, custom_name: null }], 0, nameOf)).toBe("Bandit Captain");
  });

  it.each([
    [2, "2 heroes"],
    [0, ""],
  ])("with no creatures and %i heroes reads %j, with no stray separator", (heroes, line) => {
    expect(rosterLine([], heroes, nameOf)).toBe(line);
  });
});
