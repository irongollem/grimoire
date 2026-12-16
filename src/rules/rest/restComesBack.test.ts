import { describe, expect, it } from "vitest";
import { restComesBack, type RestComesBackInput } from "./restComesBack";
import type { GrantedFeature } from "@/rules/features/characterFeatures";

const feature = (key: string, label: string) => ({ mechanics: { uses: { key, label } } }) as unknown as GrantedFeature;

const member = (over: Record<string, unknown> = {}) =>
  ({
    resources_used: {}, wildshapes_used: 0, wildshape_state: null, conditions: [], ruleset: "2014",
    death_save_successes: 0, death_save_failures: 0, ...over,
  }) as unknown as RestComesBackInput["member"];

function back(rest: "short" | "long", over: Partial<RestComesBackInput> = {}) {
  return restComesBack({
    member: member(), rest, spellSlots: [], features: [], spells: [], hp: { current: 10, max: 10 }, slowHealing: false, hitDiceBack: 0, ...over,
  });
}
const names = (rest: "short" | "long", over: Partial<RestComesBackInput> = {}) => back(rest, over).map((b) => b.name);
const slot = (pool: "spellcasting" | "pact" | "temporary", used: number) =>
  ({ level: 1, max: 2, used, pool, recovery: pool === "pact" ? "short" : pool === "temporary" ? "none" : "long" }) as const;
const spell = (over: Record<string, unknown>) =>
  ({ source_type: "racial", uses_per_day: 1, uses_remaining: 0, resets_on: "long_rest", ...over }) as RestComesBackInput["spells"][number];

describe("restComesBack pools", () => {
  const features = [feature("second_wind", "Second Wind"), feature("action_surge", "Action Surge"), feature("rage", "Rage"), feature("ki", "Ki")];
  const used = {
    action_surge: { used: 1, rest: "short" },
    second_wind: { used: 1, rest: "short" },
    ki: { used: 3, rest: "long" },
    rage: { used: 2, rest: "long", short_rest_regain: 1 },
  };

  // Bug caught: a long-rest pool promised by a nap, a partial regain promised in full, or the pools in jsonb key order.
  it("names on a short rest the short-rest pools, and only the regain of a long-rest pool", () => {
    expect(names("short", { member: member({ resources_used: used }), features })).toEqual(["Second Wind", "Action Surge", "1 use of Rage"]);
  });

  // Bug caught: a pool with nothing spent listed as coming back.
  it("lists nothing for a pool with no use spent", () => {
    expect(back("short", { member: member({ resources_used: { ki: { used: 0, rest: "short" } } }), features })).toEqual([]);
    expect(back("long", { member: member({ resources_used: { ki: { used: 0, rest: "long" } } }), features })).toEqual([]);
  });

  // Bug caught: a pool whose feature has not loaded shown as its raw key.
  it("reads an unknown pool's key as words", () => {
    expect(names("short", { member: member({ resources_used: { lay_on_hands: { used: 1, rest: "short" } } }) })).toEqual(["Lay On Hands"]);
  });
});

describe("restComesBack spell slots and innate spells", () => {
  // Bug caught: a short rest promising Spellcasting slots, or nothing for a warlock's Pact Magic.
  it("gives a short rest Pact Magic only", () => {
    expect(names("short", { spellSlots: [slot("spellcasting", 1)] })).toEqual([]);
    expect(names("short", { spellSlots: [slot("pact", 1)] })).toEqual(["Pact Magic slots"]);
  });

  // Bug caught: slots promised back to a caster who spent none, or for a created slot that only ends.
  it("gives a long rest the slots that are spent, not created ones", () => {
    expect(names("long", { spellSlots: [slot("spellcasting", 0), slot("temporary", 1)] })).toEqual([]);
    expect(names("long", { spellSlots: [slot("spellcasting", 1)] })).toEqual(["spell slots"]);
  });

  // Bug caught: the server's own filter ignored: class spells and unspent uses listed, a long-rest use given by a nap.
  it("lists innate uses only when the rest resets a spent one", () => {
    expect(names("long", { spells: [spell({})] })).toEqual(["innate spell uses"]);
    expect(names("short", { spells: [spell({})] })).toEqual([]);
    expect(names("short", { spells: [spell({ resets_on: "short_rest" })] })).toEqual(["innate spell uses"]);
    expect(names("long", { spells: [spell({ source_type: "class" }), spell({ uses_remaining: 1 }), spell({ uses_per_day: null, uses_remaining: null })] })).toEqual([]);
    expect(names("long", { spells: [spell({ uses_remaining: null })] })).toEqual(["innate spell uses"]);
  });
});

describe("restComesBack long rest and Wild Shape", () => {
  // PHB 2024 Wild Shape: a short rest gives back one use; PHB 2014: all of them.
  it("gives a druid what its own edition gives back", () => {
    expect(names("short", { member: member({ wildshapes_used: 2, ruleset: "2024" }) })).toEqual(["one Wild Shape use"]);
    expect(names("short", { member: member({ wildshapes_used: 2, ruleset: "2014" }) })).toEqual(["Wild Shape uses"]);
    expect(names("short", { member: member({ wildshapes_used: 0 }) })).toEqual([]);
    expect(names("long", { member: member({ wildshape_state: { beast_name: "Wolf" } }) })).toEqual(["Wild Shape uses"]);
  });

  // Bug caught: full hit points promised at full health, or under Slow Natural Healing.
  it("promises hit points only when some are missing and the rest heals", () => {
    expect(names("long", { hp: { current: 4, max: 10 } })).toEqual(["your hit points"]);
    expect(names("long", { hp: { current: 4, max: 10 }, slowHealing: true })).toEqual([]);
    expect(names("short", { hp: { current: 4, max: 10 } })).toEqual([]);
  });

  // Bug caught: the dice, saves and Exhaustion a long rest changes left out, or claimed after a short one.
  it("lists hit dice, death saves and Exhaustion on a long rest only", () => {
    const hurt = member({ death_save_failures: 1, conditions: [{ name: "Exhaustion", level: 2 }] });
    expect(back("long", { member: hurt, hitDiceBack: 1 }).map((b) => b.line)).toEqual([
      "1 expended hit die regained", "Death saves cleared", "Exhaustion eases to level 1",
    ]);
    expect(back("short", { member: hurt, hitDiceBack: 1 })).toEqual([]);
  });
});
