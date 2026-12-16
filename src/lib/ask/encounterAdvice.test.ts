import { describe, expect, it } from "vitest";
import { adviseEncounter, creatureXpLine, encounterAdviceContext, type AdviceCreature } from "./encounterAdvice";

const goblins = (count: number): AdviceCreature => ({ id: "gob", name: "Goblin", cr: "1/4", count });
const heroes = (n: number, level: number) => Array.from({ length: n }, () => level);

describe("adviseEncounter", () => {
  // DMG 2014 ch.13 "Evaluating Encounter Difficulty": 4 level-3 heroes have Easy 300 / Medium 600 / Hard 900 / Deadly 1600
  // (75/150/225/400 each). 3 goblins (CR 1/4, 50 XP) are 150 XP, x2 for 3-6 monsters = 300 adjusted, which is Easy.
  it("works the SRD example: 4 level-3 heroes against 3 goblins is 300 adjusted XP, Easy", () => {
    const a = adviseEncounter([goblins(3)], heroes(4, 3));
    expect(a.difficulty).toMatchObject({ rawXp: 150, multiplier: 2, adjustedXp: 300 });
    expect(a.difficulty?.partyThresholds).toEqual({ easy: 300, medium: 600, hard: 900, deadly: 1600 });
    expect(a.headline).toBe("Easy");
    expect(a.bar?.ticks.map((t) => t.xp)).toEqual([300, 600, 900, 1600]);
  });

  // Bug caught: the party's levels ignored, so a weaker party read the same word. 4 level-1 heroes: Hard is 300.
  it("a weaker party reads a harder word for the same creatures", () => {
    expect(adviseEncounter([goblins(3)], heroes(4, 1)).headline).toBe("Hard");
  });

  // Bug caught: a creature's count not reaching the XP. 6 goblins = 300 raw x2 = 600 = the level-3 party's Medium line.
  it("a higher count raises the XP and the word", () => {
    const a = adviseEncounter([goblins(6)], heroes(4, 3));
    expect(a.difficulty?.adjustedXp).toBe(600);
    expect(a.headline).toBe("Medium");
  });

  // Bug caught: Trivial/Easy answered for an empty side, which says nothing useful.
  it("asks for a creature or a hero instead of judging an empty side", () => {
    expect(adviseEncounter([], heroes(4, 3))).toMatchObject({ headline: "Add a creature", bar: null });
    expect(adviseEncounter([goblins(1)], [])).toMatchObject({ headline: "Add a hero", bar: null });
  });

  // Bug caught: the bar's fill off its scale, or running past the end when the fight is far beyond Deadly.
  it("keeps the fill and every tick inside the bar", () => {
    const a = adviseEncounter([{ id: "t", name: "Tarrasque", cr: "30", count: 1 }], heroes(4, 3));
    expect(a.bar?.fillPct).toBe(100);
    for (const t of a.bar?.ticks ?? []) expect(t.pct).toBeLessThanOrEqual(100);
    expect(a.bar?.description).toContain("Legendary");
  });
});

describe("encounterAdviceContext", () => {
  const monsters = [{ id: "m1", name: "Goblin", stat_block: { challenge_rating: "1/4" } }];
  const factions: Parameters<typeof encounterAdviceContext>[1] = [{ id: "rivals", hostile_to: ["players"] }];

  // Bug caught: an ally, or an NPC with no monster, counted as an enemy creature in the difficulty.
  it("keeps only monsters on a side against the party (the two enemy rows of one monster merge: 3 + 1)", () => {
    const out = encounterAdviceContext(
      [
        { monster_id: "m1", faction_id: "enemy", count: 3 },
        { monster_id: "m1", faction_id: "rivals", count: 1 },
        { monster_id: "m1", faction_id: "ally", count: 2 },
        { monster_id: null, faction_id: "enemy", count: 1 },
      ],
      factions,
      monsters,
    );
    expect(out.creatures.map((c) => [c.id, c.count])).toEqual([["m1", 4]]);
    expect(out.creatures[0]).toMatchObject({ name: "Goblin", cr: "1/4" });
  });
});

describe("merged rows and unknown challenge ratings", () => {
  const monsters = [{ id: "m1", name: "Goblin", stat_block: { challenge_rating: "1/4" } }];

  // Bug caught: two rows of one monster (a "Goblin" and a "Goblin Archer") became two creatures with one id, so the card had a duplicate key.
  it("merges rows of the same monster id by summing counts, the first name winning", () => {
    const out = encounterAdviceContext(
      [
        { monster_id: "m1", faction_id: "enemy", count: 2 },
        { monster_id: "m1", faction_id: "enemy", custom_name: "Goblin Archer", count: 3 },
      ],
      [],
      monsters,
    );
    expect(out.creatures).toEqual([{ id: "m1", name: "Goblin", cr: "1/4", count: 5 }]);
  });

  // Bug caught: a monster missing from the list read "No CR · 0 XP", as if it were a CR 0 creature.
  it("says CR unknown and not counted for a creature with no challenge rating", () => {
    expect(creatureXpLine(null)).toBe("CR unknown · not counted");
  });

  // Bug caught: a blank or "?" challenge rating read "CR ???" and was counted as a creature worth 0 XP.
  it("treats a blank or unreadable challenge rating as unknown", () => {
    expect(creatureXpLine("  ")).toBe("CR unknown · not counted");
    expect(creatureXpLine("?")).toBe("CR unknown · not counted");
    const a = adviseEncounter([goblins(3), { id: "x", name: "Mystery", cr: " ", count: 1 }], heroes(4, 3));
    expect(a.difficulty).toMatchObject({ rawXp: 150, adjustedXp: 300, enemyCount: 3 });
  });

  // Bug caught: a CR-less creature added XP or raised the group multiplier; 3 goblins (150 x2 = 300) plus one unknown must stay 300.
  it("leaves an unknown creature out of the XP and says so in the working", () => {
    const a = adviseEncounter([goblins(3), { id: "x", name: "Mystery", cr: null, count: 1 }], heroes(4, 3));
    expect(a.difficulty).toMatchObject({ rawXp: 150, adjustedXp: 300, enemyCount: 3 });
    expect(a.working[0]).toBe("1 creature is not counted: its challenge rating is unknown.");
  });

  // Bug caught: only unknown creatures judged as Trivial, a verdict on nothing.
  it("judges nothing when every creature is unknown", () => {
    const a = adviseEncounter([{ id: "x", name: "Mystery", cr: null, count: 2 }], heroes(4, 3));
    expect(a).toMatchObject({ headline: "CR unknown", difficulty: null, bar: null });
    expect(a.working[0]).toContain("1 creature is not counted");
  });

  // Bug caught: "CR 0.25" shown for a stored decimal; the app writes "CR 1/4" whichever form is stored.
  it.each(["0.25", "1/4"])("writes the stored CR %s as CR 1/4", (cr) => {
    expect(creatureXpLine(cr)).toBe("CR 1/4 · 50 XP each");
  });
});
