import { describe, expect, it } from "vitest";
import { NO_OCCLUDERS, occluders } from "../../../lib/battlemap/occlusion.ts";
import type { FactionDef, RunCombatant } from "../../../types/encounter.types.ts";
import type { MonsterSize } from "../../../types/monster.types.ts";
import { flankEnemy, flankingAlly, flankingOffer, oppositeAcross } from "./flanking.ts";
import type { Box } from "./sight.ts";

// Every case is drawn as a little grid, x to the right and y down, one character a square. A is the attacker, B its ally, E the
// enemy, F another creature of the enemy's side, N a bystander of a third faction. A creature that fills more than one square
// is drawn with its letter in each of them (a Large one is 2 by 2).
const SIZES: Record<number, MonsterSize> = { 1: "medium", 2: "large", 3: "huge" };
const SIDE: Record<string, string> = { A: "players", B: "players", E: "enemy", F: "enemy", N: "neutral", W: "wild" };
const factions: Pick<FactionDef, "id" | "hostile_to">[] = [
  { id: "players", hostile_to: ["enemy"] },
  { id: "enemy", hostile_to: ["players"] },
  { id: "neutral", hostile_to: [] },
  { id: "wild", hostile_to: ["players", "enemy"] },
];

function draw(grid: string[], over: Partial<Record<string, Partial<RunCombatant>>> = {}): Record<string, RunCombatant> {
  const cells: Record<string, { x: number; y: number }[]> = {};
  grid.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ".") (cells[ch] ??= []).push({ x, y }); }));
  const out: Record<string, RunCombatant> = {};
  for (const [ch, at] of Object.entries(cells)) {
    const x = Math.min(...at.map((c) => c.x));
    const y = Math.min(...at.map((c) => c.y));
    const width = Math.max(...at.map((c) => c.x)) - x + 1;
    out[ch] = {
      instance_id: ch, type: "monster", name: ch, faction_id: SIDE[ch], initiative: 10, hp: 10, max_hp: 10, ac: "12", conditions: [], curses: [],
      death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position: { x, y }, size: SIZES[width], ...over[ch],
    };
  }
  return out;
}

const flank = (grid: string[], over: Partial<Record<string, Partial<RunCombatant>>> = {}, attacker = "A"): string | null => {
  const all = draw(grid, over);
  return flankingAlly({ attacker: all[attacker], target: all.E, combatants: Object.values(all), factions, occluders: null })?.instance_id ?? null;
};

describe("flankingAlly", () => {
  it("names the ally straight across the enemy, Medium against Medium", () => {
    expect(flank(["...", "AEB", "..."])).toBe("B");
  });

  it("names the ally on the opposite corner", () => {
    expect(flank(["A..", ".E.", "..B"])).toBe("B");
    expect(flank(["..A", ".E.", "B.."])).toBe("B");
  });

  it("does not count two creatures that are only side by side", () => {
    expect(flank(["AB.", ".E.", "..."])).toBeNull();
  });

  it("does not count an ally on a neighbouring side, whose line cuts the enemy's corner off", () => {
    // A is west of the enemy and B south-east: the line in by the west face leaves by the south one, which is not opposite.
    expect(flank([".....", "AE...", "..B.."])).toBeNull();
  });

  it("does not count an ally who is not within 5 feet of the enemy", () => {
    expect(flank(["AE..B"])).toBeNull();
  });

  it("needs the attacker itself to be next to the enemy", () => {
    expect(flank(["A.EB"])).toBeNull();
  });

  it("counts a Large enemy flanked from opposite faces", () => {
    expect(flank([".EE.", "AEEB"])).toBe("B");
  });

  it("counts opposite corners of a Large enemy", () => {
    expect(flank(["A...", ".EE.", ".EE.", "...B"])).toBe("B");
  });

  it("does not count two creatures on the same face of a Large enemy", () => {
    expect(flank(["AEE.", "BEE."])).toBeNull();
  });

  it("counts a Large flanker across a Medium enemy", () => {
    expect(flank(["AA..", "AAEB"])).toBe("B");
  });

  it("does not count an incapacitated ally", () => {
    expect(flank(["AEB"], { B: { conditions: [{ name: "Stunned" }] } })).toBeNull();
  });

  it("does not count a Blinded ally, who cannot see the enemy", () => {
    expect(flank(["AEB"], { B: { conditions: [{ name: "Blinded" }] } })).toBeNull();
  });

  it("does not count a downed ally", () => {
    expect(flank(["AEB"], { B: { hp: 0 } })).toBeNull();
  });

  it("does not count a creature on the enemy's side", () => {
    expect(flank(["AEF"])).toBeNull();
  });

  // Bug caught: any creature hostile to the enemy taken as an ally, so a third party that fights the attacker too flanks for it.
  it("does not count a creature that fights the attacker as well as the enemy", () => {
    expect(flank(["AEW"])).toBeNull();
  });

  it("does not count a bystander who fights nobody", () => {
    expect(flank(["AEN"])).toBeNull();
  });

  it("lets monsters flank a character", () => {
    expect(flank(["AEB"], { A: { faction_id: "enemy" }, E: { faction_id: "players" }, B: { faction_id: "enemy" } })).toBe("B");
  });

  it("does not flank a creature the attacker does not fight", () => {
    expect(flank(["AEB"], { E: { faction_id: "players" } })).toBeNull();
  });

  it("says nothing when the attacker or the enemy has no place on the map", () => {
    const all = draw(["AEB"]);
    const unplaced = (c: RunCombatant): RunCombatant => {
      const { position: _position, ...rest } = c;
      return rest;
    };
    const ask = (attacker: RunCombatant, target: RunCombatant) => flankingAlly({ attacker, target, combatants: [attacker, target, all.B], factions, occluders: null });
    expect(ask(all.A, all.E)?.instance_id).toBe("B");
    expect(ask(unplaced(all.A), all.E)).toBeNull();
    expect(ask(all.A, unplaced(all.E))).toBeNull();
  });

  it("does not count an ally behind a wall", () => {
    const all = draw(["AEB"]);
    const ask = (occ: ReturnType<typeof occluders> | null) => flankingAlly({ attacker: all.A, target: all.E, combatants: Object.values(all), factions, occluders: occ })?.instance_id ?? null;
    expect(ask(occluders({ walls: [{ id: "w", a: [2, 0], b: [2, 1] }], doors: [], solid: [] }))).toBeNull();
    expect(ask(NO_OCCLUDERS)).toBe("B");
  });
});

describe("the geometry alone", () => {
  const b = (x: number, y: number, footprint = 1): Box => ({ anchor: { x, y }, footprint });
  it.each<[string, Box, Box, Box, boolean]>([
    ["straight across a Medium", b(0, 1), b(2, 1), b(1, 1), true],
    ["diagonal across a Medium", b(0, 0), b(2, 2), b(1, 1), true],
    ["the other diagonal", b(2, 0), b(0, 2), b(1, 1), true],
    ["in by the top, out by the right", b(0, 0), b(2, 1), b(1, 1), false],
    ["a line that only brushes a corner", b(0.75, -0.25, 0.5), b(2.75, 1.75, 0.5), b(1, 1), false],
    ["a line that misses altogether", b(0, 0), b(0, 2), b(1, 1), false],
  ])("%s", (_name, a, c, enemy, expected) => {
    expect(oppositeAcross(a, c, enemy)).toBe(expected);
    expect(oppositeAcross(c, a, enemy)).toBe(expected);
  });

  it("asks for both creatures to be within 5 feet", () => {
    expect(flankEnemy(b(0, 1), b(2, 1), b(1, 1))).toBe(true);
    expect(flankEnemy(b(0, 1), b(3, 1), b(1, 1))).toBe(false);
  });
});

describe("flankingOffer", () => {
  const offer = (grid: string[], over: Partial<Record<string, Partial<RunCombatant>>> = {}) => {
    const all = draw(grid, over);
    return flankingOffer({ attacker: all.A, target: all.E, combatants: Object.values(all), factions, occluders: null });
  };

  it("names the ally the map shows", () => {
    expect(offer(["AEB"])).toEqual({ ally: "B" });
  });

  // Bug caught: a map that shows no ally read as "unknown", so the person is offered advantage the positions rule out.
  it("is nothing when the map shows no one opposite", () => {
    expect(offer(["AB.", ".E.", "..."])).toBeUndefined();
  });

  // Bug caught: a creature with no place read as "not flanking", so a table with no map could never have the advantage.
  it("is unknown when the attacker or the enemy has no place on the map", () => {
    const all = draw(["AEB"]);
    const { position: _p, ...unplaced } = all.A;
    expect(flankingOffer({ attacker: unplaced, target: all.E, combatants: Object.values(all), factions, occluders: null })).toBe("unknown");
  });
});
