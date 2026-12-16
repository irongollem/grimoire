import { describe, expect, it } from "vitest";
import { ASK_GENERATORS } from "@edge-shared/agent/askContract";
import {
  chooseHabitat, encounterName, encounterPlan, howMany, placeHabitat, rollWilderness, wildernessFleshOut,
  type HabitatPlace, type WildernessRollEnv,
} from "./wildernessRoll";
import { BOOK_TABLE } from "@/lib/rollTables/tablesBook";
import type { RolledPart } from "@/lib/ask/askRoll";
import type { RollTable } from "@/types/rollTable.types";

const WOLF = { kind: "monster" as const, id: "srd_wolf" };
/** Twelve faces: even ones name the wolf, odd ones name nothing. */
const FOREST = {
  id: BOOK_TABLE.wilderness.forest,
  name: "Wilderness: Forest",
  dice: "1d12",
  entries: Array.from({ length: 12 }, (_, i) => ({
    id: `f${i}`, min: i + 1, max: i + 1,
    label: i % 2 === 0 ? `Wolves shadow a hunter ${i}` : `A shrine ${i}`,
    ...(i % 2 === 0 ? { ref: WOLF } : {}),
  })),
} as unknown as RollTable;

function env(over: Partial<WildernessRollEnv> = {}): WildernessRollEnv {
  return {
    find: (id) => (id === FOREST.id ? FOREST : null),
    monsterFor: (ref) => (ref.id === "srd_wolf" ? { id: "srd_wolf", name: "Wolf" } : null),
    ...over,
  };
}
function rolled(e = env(), seed = 3) {
  const result = rollWilderness(e, "forest", seed);
  if (!result.ok) throw new Error("expected a roll");
  return result;
}
/** The seed whose roll lands on a linked entry / an unlinked one. */
function seedWhere(linked: boolean, e = env()) {
  for (let seed = 1; seed < 500; seed++) {
    const r = rolled(e, seed);
    if ((r.links.monsterOf(r.parts[0]!.value) !== null) === linked) return seed;
  }
  throw new Error("no seed");
}
const place = (over: Partial<HabitatPlace> = {}): HabitatPlace => ({ id: "p", parent_id: null, terrain: null, climate: null, ...over });
const byId = (...places: HabitatPlace[]) => new Map(places.map((p) => [p.id, p]));
const ids = () => "slot-1";

describe("habitat precedence", () => {
  // Bug caught: the place's habitat winning over the one the DM picked on the card.
  it("the card's pick beats the place's, and the place beats asking", () => {
    const forest = place({ terrain: "forest" });
    expect(chooseHabitat("desert", forest, byId(forest))).toEqual({ habitat: "desert", from: "card" });
    expect(chooseHabitat(null, forest, byId(forest))).toEqual({ habitat: "forest", from: "place" });
    expect(chooseHabitat(null, null, byId())).toBeNull();
  });

  // Bug caught: a place whose land is plains (or says nothing) guessing a habitat; the DM must pick.
  it("a place that reads as none of the six, and a word that is no habitat, derive nothing", () => {
    const plains = place({ terrain: "plains" });
    expect(chooseHabitat(null, plains, byId(plains))).toBeNull();
    expect(chooseHabitat("tundra", null, byId())).toBeNull();
  });

  // Bug caught: a district with no terrain of its own reading as no habitat although its region is a forest.
  it("a place with no terrain or climate takes its parent's", () => {
    const wood = place({ id: "wood", terrain: "forest" });
    const glade = place({ id: "glade", parent_id: "wood" });
    expect(placeHabitat(glade, byId(wood, glade))).toBe("forest");
  });

  // Bug caught: a parent loop hanging the roll.
  it("a place whose parents loop still answers", () => {
    const a = place({ id: "a", parent_id: "b" });
    const b = place({ id: "b", parent_id: "a" });
    expect(placeHabitat(a, byId(a, b))).toBeNull();
  });
});

describe("rollWilderness", () => {
  // Bug caught: a table that is not there (its book is off) rolling an empty situation instead of asking for the book.
  it("asks for the book when the habitat's table is not there", () => {
    const result = rollWilderness(env({ find: () => null }), "forest", 1);
    expect(result).toMatchObject({ ok: false, needsBook: { slug: expect.any(String) } });
  });

  it("rolls the situation from the habitat's table, credits it, and sets how many to one, unrollable", () => {
    const r = rolled();
    const [situation, count] = r.parts;
    expect(situation).toMatchObject({ key: "situation", rollable: true });
    expect(situation!.source).toContain("Wilderness: Forest");
    expect(count).toEqual({ key: "how_many", label: "How many", value: "1", source: null, rollable: false });
  });

  // Bug caught: a re-render or a reroll reading the clock: the same seed must land the same entry.
  it("is a pure function of its seed", () => {
    expect(rolled(env(), 9).parts).toEqual(rolled(env(), 9).parts);
    const values = new Set(Array.from({ length: 30 }, (_, i) => rolled(env(), i).parts[0]!.value));
    expect(values.size).toBeGreaterThan(3);
  });

  // Bug caught: the creature named in the small print but not linked, or linked when the campaign cannot see it.
  it("links the visible creature's page, and no link when it is hidden", () => {
    expect(rolled(env(), seedWhere(true)).parts[0]!.link).toEqual({ label: "Open Wolf", to: "/monsters/srd_wolf" });
    expect(rolled(env({ monsterFor: () => null }), seedWhere(true)).parts[0]!.link).toBeUndefined();
  });

  // Bug caught: the situation's source small print forgetting the creature, or naming one the campaign cannot see.
  it("names the linked monster in the small print only when the campaign has it", () => {
    const linked = rolled(env(), seedWhere(true));
    expect(linked.parts[0]!.source).toContain("Wolf");
    const hidden = env({ monsterFor: () => null });
    const off = rolled(hidden, seedWhere(true));
    expect(off.parts[0]!.source).not.toContain("Wolf");
    expect(off.links.monsterOf(off.parts[0]!.value)).toBeNull();
  });

  // Bug caught: the link staying with the first roll, so a rerolled situation started the old creature.
  it("a reroll moves the link with the situation, and never rerolls how many", () => {
    const r = rolled(env(), seedWhere(true));
    const next = r.reroll("situation", seedWhere(false, env()) + 1000, r.parts);
    expect(next.key).toBe("situation");
    const count = r.parts[1]!;
    expect(r.reroll("how_many", 5, r.parts)).toEqual(count);
    for (let seed = 1; seed < 40; seed++) {
      const again = r.reroll("situation", seed, r.parts);
      expect(r.links.monsterOf(again.value) !== null).toBe(again.source!.includes("Wolf"));
    }
  });
});

describe("howMany", () => {
  const parts = (value: string): RolledPart[] => [{ key: "how_many", label: "How many", value, source: null, rollable: false }];
  // Bug caught: "0", "3 wolves", "2.5", an empty box and 99 reaching a combatant line.
  it.each([["1", 1], [" 4 ", 4], ["20", 20], ["0", null], ["21", null], ["99", null], ["", null], ["2.5", null], ["3 wolves", null], ["-2", null], ["abc", null]])("%j reads as %j", (typed, expected) => {
    expect(howMany(parts(typed))).toBe(expected);
  });
});

describe("encounterPlan", () => {
  function plan(seed: number, edit: (parts: RolledPart[]) => void = () => {}, e = env()) {
    const r = rolled(e, seed);
    const parts = r.parts.map((p) => ({ ...p }));
    edit(parts);
    return encounterPlan(parts, r.links, ids);
  }

  it("starts one combatant line of the linked monster x how many, named from the situation, with the situation as its description", () => {
    const result = plan(seedWhere(true), (parts) => { parts[1]!.value = "3"; });
    if (!result.ok) throw new Error(result.error);
    expect(result.combatants).toEqual([{ id: "slot-1", monster_id: "srd_wolf", npc_id: null, count: 3, faction_id: "enemy", custom_name: null }]);
    expect(result.name).toMatch(/^Wolves shadow a hunter/);
    expect(result.description).toContain("Wolves shadow a hunter");
  });

  // Bug caught: an entry with no link still offering an encounter (an empty combatant line).
  it("an entry that links no monster starts nothing", () => {
    expect(plan(seedWhere(false))).toMatchObject({ ok: false, error: expect.stringContaining("no creature") });
  });

  // Bug caught: a monster in a book the campaign switched off becoming a combatant the DM cannot open.
  it("a monster the campaign cannot see starts nothing", () => {
    expect(plan(seedWhere(true), () => {}, env({ monsterFor: () => null }))).toMatchObject({ ok: false });
  });

  // Bug caught: the DM rewriting the situation and the old monster still starting.
  it("a situation typed over names no creature any more", () => {
    expect(plan(seedWhere(true), (parts) => { parts[0]!.value = "The wolves have gone; a trader waits."; })).toMatchObject({ ok: false });
  });

  // Bug caught: a bad how many saving a combatant of NaN or 0.
  it("refuses a how many that is not a whole number from 1 to 20", () => {
    expect(plan(seedWhere(true), (parts) => { parts[1]!.value = "lots"; })).toMatchObject({ ok: false, error: expect.stringContaining("1 to 20") });
    expect(plan(seedWhere(true), (parts) => { parts[1]!.value = "21"; })).toMatchObject({ ok: false });
  });
});

describe("encounterName", () => {
  it("is the first sentence, cut at a word when long", () => {
    expect(encounterName("A stag in a snare. The poachers are close.")).toBe("A stag in a snare");
    const long = encounterName(`${"word ".repeat(30)}end`);
    expect(long.length).toBeLessThanOrEqual(62);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("wildernessFleshOut", () => {
  it("hands the situation to the encounter card, with the place only when one was kept, using keys the encounter contract lists", () => {
    const parts: RolledPart[] = [{ key: "situation", label: "Situation", value: " A stag in a snare. ", source: null, rollable: true }];
    expect(wildernessFleshOut(parts, null)).toEqual({ generator: "encounter", concept: "A stag in a snare.", inputs: {} });
    const withPlace = wildernessFleshOut(parts, "loc-1");
    expect(withPlace.inputs).toEqual({ location_id: "loc-1" });
    const encounter = ASK_GENERATORS.find((g) => g.id === "encounter");
    expect(Object.keys(withPlace.inputs).every((key) => key in (encounter?.inputs ?? {}))).toBe(true);
  });
});
