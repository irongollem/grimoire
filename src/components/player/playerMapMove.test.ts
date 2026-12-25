import { describe, expect, it } from "vitest";
import { actsBefore, moveTo, ownChoice, panToCentre, pointerToCell, type OwnGround } from "./playerMapMove";
import { occluders, type OccluderInput } from "@/lib/battlemap/occlusion";
import { gridBounds, nothingDrawn, walkReach, walkTerrain } from "@/rules/fight/terrain/walk";
import type { ReachCreature } from "@/rules/fight/terrain/reach";
import type { RunCombatant } from "@/types/encounter.types";

const at = (x: number, y: number) => ({ x, y });
const person = (instance_id: string, name: string, reveal_state?: "revealed" | "unseen" | "hidden") =>
  ({ instance_id, name, reveal_state }) as RunCombatant;

describe("pointerToCell", () => {
  it("measures from the grid origin, not the page, so a panned map still hits the right square", () => {
    // x: (162.5 - host 10 - origin 40) / 50px cells = 2.25; y: (60 - 20 - 0) / 50 = 0.8
    expect(pointerToCell({ clientX: 162.5, clientY: 60 }, { left: 10, top: 20 }, at(40, 0), 50)).toEqual(at(2.25, 0.8));
  });
});

describe("moveTo", () => {
  const base = { instanceId: "p-1", from: at(2, 2), footprint: 1, speed: 30, usedFeet: 0 };

  it("the square the token stands on makes no move", () => {
    expect(moveTo({ ...base, to: at(2, 2) })).toBeNull();
  });

  it("4 squares across is 20 of 30 ft and within the speed (PHB 2024 'Moving': 5 ft a square)", () => {
    const m = moveTo({ ...base, to: at(6, 2) });
    expect(m?.feetText).toBe("20 of 30 ft");
    expect(m?.state).toBe("within");
  });

  it("feet already moved this turn count toward the total and tip a move into a Dash", () => {
    const m = moveTo({ ...base, usedFeet: 20, to: at(5, 2) });
    expect(m?.feetText).toBe("35 of 30 ft");
    expect(m?.state).toBe("dash");
  });

  it("past twice the speed reads beyond, and a move is still returned (the counter never refuses)", () => {
    const m = moveTo({ ...base, to: at(15, 2) });
    expect(m?.state).toBe("beyond");
    expect(m?.plan.steps).toHaveLength(13);
  });

  it("without a known speed it shows plain feet and never colours a Dash", () => {
    const m = moveTo({ ...base, speed: null, to: at(12, 2) });
    expect(m?.feetText).toBe("50 ft");
    expect(m?.state).toBe("within");
  });
});

describe("ownChoice", () => {
  const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, a, b });
  // A 10x10 map. The wall runs down x=3 from the top to y=4, so the way from (1,1) to (5,1) goes under it.
  const WALL = wall("w", [3, 0], [3, 4]);

  function ground(drawing: Partial<OccluderInput>, others: ReachCreature[] = [], footprint = 1, difficult: string[] = [], ruleset: "2014" | "2024" = "2024"): OwnGround {
    const walk = { occluders: occluders({ walls: [], doors: [], solid: [], ...drawing }), bounds: gridBounds({ cols: 10, rows: 10 }), difficult: new Set(difficult) };
    const mover = { anchor: at(1, 1), footprint, size: footprint === 2 ? ("large" as const) : ("medium" as const) };
    return {
      drawn: !nothingDrawn(walk.occluders),
      terrain: walkTerrain(walk),
      mover,
      others,
      ruleset,
      reach: (past) => walkReach({ mover, budgetFeet: 1000, ground: walk, others: past, ruleset }),
    };
  }
  const choose = (g: OwnGround | null, to = at(5, 1), footprint = 1) =>
    ownChoice({ instanceId: "p-1", from: at(1, 1), footprint, to, speed: 30, usedFeet: 0, ground: g });
  const crosses = (steps: { x: number; y: number }[]) =>
    steps.some((s, i) => i > 0 && steps[i - 1].x < 3 !== s.x < 3 && s.y < 4);

  it("goes round a wall, counts the way round, and offers straight there with its own feet", () => {
    const c = choose(ground({ walls: [WALL] }));
    expect(c?.walk && crosses([c.walk.plan.from, ...c.walk.plan.steps.map((s) => s.to)])).toBe(false);
    expect(c?.walk?.plan.to).toEqual(at(5, 1));
    // 7 squares: down to the row under the wall end, across, and up, without clipping its corner.
    expect(c?.walk?.feetText).toBe("35 of 30 ft");
    expect(c?.straight?.feetText).toBe("20 of 30 ft");
  });

  it("offers nothing second where the straight line is open, though walls are drawn elsewhere", () => {
    const c = choose(ground({ walls: [WALL] }), at(1, 6));
    expect(c?.walk?.plan.feet).toBe(25);
    expect(c?.straight).toBeNull();
  });

  it("has no walk into a square walled all round, only straight there", () => {
    const box = [wall("n", [5, 1], [6, 1]), wall("s", [5, 2], [6, 2]), wall("w", [5, 1], [5, 2]), wall("e", [6, 1], [6, 2])];
    const c = choose(ground({ walls: box }));
    expect(c?.walk).toBeNull();
    expect(c?.straight?.plan.to).toEqual(at(5, 1));
  });

  it("goes round a fence, which stops a step and not sight", () => {
    expect(choose(ground({ barriers: [WALL] }))?.straight).not.toBeNull();
  });

  it("goes round a closed door and straight through an open one", () => {
    const door = (open: boolean) => ground({ walls: [wall("a", [3, 0], [3, 1]), wall("b", [3, 2], [3, 4])], doors: [{ ...wall("d", [3, 1], [3, 2]), open }] });
    expect(choose(door(false))?.straight).not.toBeNull();
    expect(choose(door(true))?.straight).toBeNull();
  });

  it("will not take a Large token through a gap only its corner square fits", () => {
    const gap = { walls: [wall("a", [3, 0], [3, 1]), wall("b", [3, 2], [3, 10])] };
    expect(choose(ground(gap))?.walk?.plan.feet).toBe(20);
    expect(choose(ground(gap, [], 2), at(5, 1), 2)?.walk).toBeNull();
  });

  it("goes round an enemy in the line, but onto a square someone stands on stays the player's call", () => {
    const foe = (x: number): ReachCreature => ({ anchor: at(x, 1), footprint: 1, size: "medium", hostile: true, incapacitated: false });
    const drawn = { walls: [wall("far", [9, 8], [9, 9])] };
    expect(choose(ground(drawn, [foe(3)]))?.straight).not.toBeNull();
    expect(choose(ground(drawn, [foe(5)]))).toMatchObject({ straight: null, walk: { plan: { to: at(5, 1) } } });
  });

  it("pays double on difficult ground along an open line, on a drawn map and on a bare picture (PHB 2024 'Difficult Terrain')", () => {
    const far = { walls: [wall("far", [9, 8], [9, 9])] };
    for (const drawing of [far, {}]) {
      const c = choose(ground(drawing, [], 1, ["2,1", "3,1"]));
      expect(c).toMatchObject({ straight: null, walk: { feetText: "30 of 30 ft" } });
      expect(c?.walk?.label).toContain("difficult terrain");
    }
  });

  it("goes round a wall by the cheaper ground, and straight there pays for no ground", () => {
    // The wall stands from y=3 to y=6, so from (1,4) to (5,4) over the top and under the end are equally long.
    const middle = { walls: [wall("m", [3, 3], [3, 6])] };
    const mud = (y: number) => [2, 3, 4].map((x) => `${x},${y}`);
    const from = (g: OwnGround): OwnGround => ({ ...g, mover: { ...g.mover, anchor: at(1, 4) }, reach: (past) => walkReach({ mover: { ...g.mover, anchor: at(1, 4) }, budgetFeet: 1000, ground: { occluders: occluders({ doors: [], solid: [], ...middle }), bounds: g.terrain.bounds, difficult: g.terrain.difficult }, others: past, ruleset: g.ruleset }) });
    const rows = (slow: string[]) => {
      const c = ownChoice({ instanceId: "p-1", from: at(1, 4), footprint: 1, to: at(5, 4), speed: 30, usedFeet: 0, ground: from(ground(middle, [], 1, slow)) });
      expect(c?.straight?.plan.feet).toBe(20);
      return c?.walk?.plan.steps.map((s) => s.to.y);
    };
    expect(Math.max(...(rows([...mud(0), ...mud(1), ...mud(2)]) ?? []))).toBeGreaterThan(5);
    expect(Math.min(...(rows([...mud(6), ...mud(7), ...mud(8), ...mud(9)]) ?? []))).toBeLessThan(3);
  });

  it("pays double through an ally's space by the 2014 rules, once in the mud, and not by the 2024 rules", () => {
    const ally: ReachCreature = { anchor: at(3, 1), footprint: 1, size: "medium", hostile: false, incapacitated: false };
    const far = { walls: [wall("far", [9, 8], [9, 9])] };
    expect(choose(ground(far, [ally], 1, [], "2014"))?.walk?.plan.feet).toBe(25);
    expect(choose(ground(far, [ally], 1, ["3,1"], "2014"))?.walk?.plan.feet).toBe(25);
    expect(choose(ground(far, [ally]))?.walk?.plan.feet).toBe(20);
  });

  it("on a map it knows nothing of is the straight line and nothing else", () => {
    expect(choose(null)).toMatchObject({ straight: null, walk: { feetText: "20 of 30 ft" } });
  });
});

describe("panToCentre", () => {
  it("moves the map so the token's middle sits at the host's middle", () => {
    // Origin 0,0, 50px cells, token at cell 4,2 (middle 4.5,2.5 -> 225,125); host 300x200 wants 150,100.
    const pan = panToCentre({ hostW: 300, hostH: 200, origin: at(0, 0), cellPx: 50, pan: at(10, 10), at: at(4, 2), footprint: 1 });
    expect(pan).toEqual(at(10 + 150 - 225, 10 + 100 - 125));
  });

  it("centres a Large token on its middle, not its corner", () => {
    const pan = panToCentre({ hostW: 300, hostH: 200, origin: at(0, 0), cellPx: 50, pan: at(0, 0), at: at(4, 2), footprint: 2 });
    expect(pan).toEqual(at(150 - 250, 100 - 150));
  });
});

describe("actsBefore", () => {
  it("names the revealed creature just ahead of the player", () => {
    expect(actsBefore([person("a", "Ogre"), person("p-1", "Wren")], "p-1")).toBe("Ogre");
  });

  it("wraps: first in the order is after whoever is last", () => {
    expect(actsBefore([person("p-1", "Wren"), person("b", "Goblin")], "p-1")).toBe("Goblin");
  });

  it("never names an unseen creature", () => {
    expect(actsBefore([person("a", "Ash-wight", "unseen"), person("p-1", "Wren")], "p-1")).toBeNull();
  });

  it("says nothing when the player is not in the order", () => {
    expect(actsBefore([person("a", "Ogre"), person("b", "Goblin")], "p-1")).toBeNull();
  });
});
