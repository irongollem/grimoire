import { describe, expect, it } from "vitest";
import type { AppliedCondition } from "../../types/condition.types.ts";
import type { PassiveEffect, Sourced } from "../../systems/dnd5e/engine/effects.types.ts";
import type { EngineFeature } from "../../systems/dnd5e/engine/subject.types.ts";
import { baseSpeedsOfText, characterSpeeds, creatureSpeeds, memberBaseSpeeds, printedSpeeds, sheetSpeeds, speedLine, speedText } from "./creatureSpeed.ts";

const feature = (id: string, ...passive: PassiveEffect[]): EngineFeature => ({ feature: { id, name: id }, mechanics: { passive } });
const item = (id: string, effect: PassiveEffect): Sourced => ({ effect, source: { kind: "item", id, label: id } });
const flat = (value: number) => [{ kind: "flat" as const, value }];

describe("creatureSpeeds", () => {
  // Bug: only the walking speed was asked, so a feature's "climb speed equal to your Speed" never showed.
  it("gives a movement a feature grants, from the walking speed with its bonus", () => {
    const roving = feature("roving", { kind: "speed", mode: "walk", op: "add", value: flat(10) }, { kind: "speed", mode: "climb", op: "as_walk", value: [] });
    const { speeds, reasons } = creatureSpeeds({ base: { walk: 30 }, creature: { conditions: [], features: [roving] }, ruleset: "2024" });
    expect(speeds).toEqual({ walk: 40, climb: 40 });
    expect(reasons.climb?.map((r) => r.source.id)).toEqual(["roving", "roving"]);
  });

  // Bug: a movement nobody has was listed as 0 ft.
  it("leaves out a movement with no base and nothing giving it, but always has walk", () => {
    expect(creatureSpeeds({ base: {}, creature: { conditions: [] }, ruleset: "2024" }).speeds).toEqual({ walk: 0 });
    expect(creatureSpeeds({ base: { walk: 30, fly: 60 }, creature: { conditions: [] }, ruleset: "2024" }).speeds).toEqual({ walk: 30, fly: 60 });
  });

  // Bug: "+10 to every speed" gave a creature with no wings a fly speed of 10 ft.
  it("a bonus to every speed raises the speeds it has and gives it no new one", () => {
    const swift = feature("swift", { kind: "speed", mode: "all", op: "add", value: flat(10) });
    expect(creatureSpeeds({ base: { walk: 30, swim: 20 }, creature: { conditions: [], features: [swift] }, ruleset: "2024" }).speeds).toEqual({ walk: 40, swim: 30 });
  });

  // Bug: a swim speed that only a trait gives (the species lists none) was left out.
  it("a bonus to one movement gives that movement", () => {
    const gills = feature("gills", { kind: "speed", mode: "swim", op: "add", value: flat(30) });
    expect(creatureSpeeds({ base: { walk: 30 }, creature: { conditions: [], features: [gills] }, ruleset: "2024" }).speeds).toEqual({ walk: 30, swim: 30 });
  });

  // Bug: a Grappled creature kept its fly speed on the sheet.
  it("a stopped creature shows 0 for every movement it has", () => {
    const { speeds } = creatureSpeeds({ base: { walk: 30, fly: 60 }, creature: { conditions: [{ name: "Grappled" }] }, ruleset: "2024" });
    expect(speeds).toEqual({ walk: 0, fly: 0 });
  });

  const cond = (name: string, level?: number): AppliedCondition => (level === undefined ? { name } : { name, level });
  const walk = (conditions: AppliedCondition[], ruleset: "2014" | "2024", base = 30) => creatureSpeeds({ base: { walk: base }, creature: { conditions }, ruleset }).speeds.walk;

  it.each(["Grappled", "Paralyzed", "Petrified", "Restrained", "Stunned", "Unconscious"])("%s sets the walk to 0 under 2014", (name) => {
    // Bug: omitting one of the six conditions whose 2014 text says the speed is 0 or the creature can't move.
    expect(walk([cond(name)], "2014")).toBe(0);
  });

  it.each(["Grappled", "Paralyzed", "Petrified", "Restrained", "Unconscious"])("%s sets the walk to 0 under 2024", (name) => {
    expect(walk([cond(name)], "2024")).toBe(0);
  });

  it("Stunned stops a walk under 2014 but not under 2024", () => {
    // Bug: applying the 2014 list to a 2024 campaign, freezing a Stunned creature the book lets walk.
    expect(walk([cond("Stunned")], "2014")).toBe(0);
    expect(walk([cond("Stunned")], "2024")).toBe(30);
  });

  it("a condition that does not touch speed leaves it alone", () => {
    // Bug: treating any condition as immobilising.
    expect(walk([cond("Poisoned"), cond("Prone")], "2014")).toBe(30);
  });

  it("Exhaustion halves under 2014 from level 2 and takes 5 ft a level under 2024", () => {
    // Bug: applying one edition's Exhaustion to the other, or ignoring level 1 (which does not touch speed).
    expect(walk([cond("Exhaustion", 2)], "2014")).toBe(15);
    expect(walk([cond("Exhaustion", 1)], "2014")).toBe(30);
    expect(walk([cond("Exhaustion", 2)], "2014", 25)).toBe(12);
    expect(walk([cond("Exhaustion", 2)], "2024")).toBe(20);
    expect(walk([cond("Exhaustion", 5)], "2024")).toBe(5);
  });

  it("Exhaustion 5 and 6 stop a walk under 2014, level 6 cannot push 2024 below 0", () => {
    expect(walk([cond("Exhaustion", 4)], "2014")).toBe(15);
    expect(walk([cond("Exhaustion", 5)], "2014")).toBe(0);
    expect(walk([cond("Exhaustion", 6)], "2014")).toBe(0);
    expect(walk([cond("Exhaustion", 6)], "2024")).toBe(0);
  });

  // Bug: heavy armor's penalty never reached the speed a sheet shows, and a Dwarf was slowed by it.
  it("applies worn armor's Strength penalty, and a Dwarf's exemption lifts it", () => {
    const penalty = item("plate", { kind: "speed", mode: "all", op: "add", value: flat(-10), when: { strength_below: 15 } });
    const weak = { conditions: [], items: [penalty], abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
    expect(creatureSpeeds({ base: { walk: 25 }, creature: weak, ruleset: "2014" }).speeds.walk).toBe(15);
    const dwarf = { ...weak, features: [feature("dwarf", { kind: "armor_speed_exempt" })] };
    expect(creatureSpeeds({ base: { walk: 25 }, creature: dwarf, ruleset: "2014" }).speeds.walk).toBe(25);
  });
});

describe("baseSpeedsOfText", () => {
  // Bug: hover came out as its own movement, so a hovering creature had no fly speed.
  it("reads a stat block's speed, hover as fly", () => {
    expect(baseSpeedsOfText("30 ft., fly 60 ft. (hover), swim 20 ft.")).toEqual({ walk: 30, fly: 60, swim: 20 });
    expect(baseSpeedsOfText("climb 30 ft.")).toEqual({ climb: 30 });
  });
  it("is empty for no text", () => {
    expect(baseSpeedsOfText(null)).toEqual({});
    expect(baseSpeedsOfText(undefined)).toEqual({});
  });
});

describe("memberBaseSpeeds", () => {
  // Bug: the species' walk overwrote the member's own, or the subrace's fly was ignored.
  it("takes the walk from the member and the rest from the species with the subrace over it", () => {
    expect(memberBaseSpeeds(35, { speed: { walk: 30, fly: 30, swim: 30 }, subrace: { speed: { fly: 50, walk: 99 } } })).toEqual({ walk: 35, fly: 50, swim: 30 });
    expect(memberBaseSpeeds(30, null)).toEqual({ walk: 30 });
    expect(memberBaseSpeeds(30, { speed: null, subrace: null })).toEqual({ walk: 30 });
  });
});

describe("speedText", () => {
  it("puts walk first even at 0, then the others in a fixed order", () => {
    expect(speedText({ swim: 30, walk: 40, fly: 60 })).toBe("40 ft, fly 60 ft, swim 30 ft");
    expect(speedText({ walk: 0, burrow: 10, climb: 20 })).toBe("0 ft, climb 20 ft, burrow 10 ft");
  });
});

describe("characterSpeeds", () => {
  const winged = { speed: 30, origin_grants: { species: { speed: { walk: 30, fly: 50 }, subrace: null } } };
  const none = { conditions: [] };
  // Bug: a shaped character kept its own walk and its species' wings beside the beast's.
  it("while shaped the form's text is the base, never the member's", () => {
    const shaped = characterSpeeds({ member: winged, form: { speed: "40 ft., swim 40 ft." }, creature: none, ruleset: "2024" });
    expect(shaped?.speeds).toEqual({ walk: 40, swim: 40 });
    expect(characterSpeeds({ member: winged, form: null, creature: none, ruleset: "2024" })?.speeds).toEqual({ walk: 30, fly: 50 });
  });
  // Bug: a form whose block had not loaded fell back to the member's walk.
  it("is null while a shaped form's speed is unknown", () => {
    expect(characterSpeeds({ member: winged, form: { speed: undefined }, creature: none, ruleset: "2024" })).toBeNull();
    expect(characterSpeeds({ member: winged, form: { speed: "" }, creature: none, ruleset: "2024" })).toBeNull();
  });
});

describe("sheetSpeeds", () => {
  const member = { speed: 30, origin_grants: { species: null } };
  const roving = feature("Roving", { kind: "speed", mode: "walk", op: "add", value: flat(10) });
  // Bug: a printed sheet showed the stored number, or took a condition that would be off the paper by the next turn.
  it("counts features and gear but never conditions, which the caller cannot hand it", () => {
    expect(sheetSpeeds({ member, creature: { features: [roving] }, ruleset: "2024" }).speeds.walk).toBe(40);
    expect(sheetSpeeds({ member, creature: { features: [roving], conditions: [{ name: "Grappled" }] } as never, ruleset: "2024" }).speeds.walk).toBe(40);
  });
});

describe("speedLine", () => {
  // Bug: a tile that fits one number printed all movements, or lost the reasons.
  it("splits the walk from the other movements and names what moved them", () => {
    const winged = creatureSpeeds({ base: { walk: 30, fly: 60 }, creature: { conditions: [], features: [feature("Fast Movement", { kind: "speed", mode: "walk", op: "add", value: flat(10) })] }, ruleset: "2024" });
    expect(speedLine(winged)).toEqual({
      walkFeet: 40, walk: "40 ft", others: "fly 60 ft", text: "40 ft, fly 60 ft", title: "Fast Movement", tip: "40 ft, fly 60 ft (Fast Movement)",
    });
  });
  it("has no other movements and no title for a plain walker, and a dash for an unknown speed", () => {
    expect(speedLine(creatureSpeeds({ base: { walk: 30 }, creature: { conditions: [] }, ruleset: "2024" }))).toMatchObject({ others: null, title: null, tip: "30 ft" });
    expect(speedLine(null)).toMatchObject({ walkFeet: null, walk: "\u2014", others: null });
  });
});

describe("printedSpeeds", () => {
  it("is null when the text names no speed, so an unknown base is never read as 0", () => {
    expect(printedSpeeds("")).toBeNull();
    expect(printedSpeeds(undefined)).toBeNull();
    expect(printedSpeeds("fly 60 ft.")).toEqual({ fly: 60 });
  });
});
