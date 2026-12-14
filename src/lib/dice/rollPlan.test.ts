import { describe, expect, it } from "vitest";
import { NORMAL_ROLL, type DiceRules, type RollOffer } from "./diceRules";
import { planRoll, type RollBasis } from "./rollPlan";

/** A system whose combine is "any of each cancels", as the neutral planner must hand over every source at once. */
const rules = {
  combine: (modes: readonly string[]) => {
    const up = modes.includes("up");
    const down = modes.includes("down");
    return up && down ? NORMAL_ROLL : up ? "up" : down ? "down" : NORMAL_ROLL;
  },
} as unknown as DiceRules;

const basis = (over: Partial<RollBasis> = {}): RollBasis => ({ modes: [], modifier: 3, bonus: [], floor: null, ...over });
const brave: RollOffer = { id: "brave", label: "Brave", mode: "up" };

describe("planRoll", () => {
  it("leaves the roll alone when no offer is ticked", () => {
    expect(planRoll(rules, basis({ modes: ["down"] }), [brave], [])).toMatchObject({ mode: "down", modifier: 3 });
  });

  it("hands over every source undecided, so a roll can be rescored from them", () => {
    expect(planRoll(rules, basis({ modes: ["down"] }), [brave], ["brave"]).modes).toEqual(["down", "up"]);
  });

  // Bug caught: a player's "Normal" pick kept as a source, so a corrected card's sources read "normal" beside the real ones.
  it("keeps only the sources that pull a way, never a Normal pick", () => {
    expect(planRoll(rules, basis({ modes: ["down", NORMAL_ROLL] }), [], []).modes).toEqual(["down"]);
  });

  it("decides over every source at once: a ticked advantage against one disadvantage and one advantage is still a straight roll", () => {
    // A pairwise fold ((down + up) -> normal, then + up) would end on "up".
    expect(planRoll(rules, basis({ modes: ["down", "up"] }), [brave], ["brave"]).mode).toBe(NORMAL_ROLL);
  });

  it("applies a ticked offer's mode, modifier, die and floor", () => {
    const offers: RollOffer[] = [
      { id: "a", label: "A", mode: "up", modifier: 2, dice: "1d4", floor: 10 },
      { id: "b", label: "B", floor: 12 },
    ];
    const plan = planRoll(rules, basis(), offers, ["a", "b"]);
    expect(plan).toEqual({ mode: "up", modes: ["up"], modifier: 5, bonus: [{ sides: 4, sign: 1 }], floor: 12, unreadable: [] });
  });

  it("puts an offer die's flat part into the modifier and reports a term it cannot use", () => {
    const plan = planRoll(rules, basis(), [{ id: "a", label: "A", dice: "1d4+1" }, { id: "b", label: "B", dice: "1d7" }], ["a", "b"]);
    expect(plan.modifier).toBe(4);
    expect(plan.bonus).toHaveLength(1);
    expect(plan.unreadable).toEqual(["1d7"]);
  });

  it("ignores an unticked offer and an id that names no offer", () => {
    const plan = planRoll(rules, basis(), [{ id: "a", label: "A", modifier: 9 }], ["nope"]);
    expect(plan.modifier).toBe(3);
  });

  it("keeps bonus dice in the order a prompt asks for them, whatever order they arrive in", () => {
    const plan = planRoll(rules, basis({ bonus: [{ sides: 6, sign: -1 }, { sides: 4, sign: 1 }] }), [], []);
    expect(plan.bonus.map((d) => `${d.sign}d${d.sides}`)).toEqual(["1d4", "-1d6"]);
  });
});
