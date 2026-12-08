import { describe, expect, it } from "vitest";
import {
  leadsSection, MAX_OFFERED, MAX_RUMOURS, offeredBy, placeAndAbove, PLACE_STEPS, rumourCandidates, rumoursHeard, type OpenQuest,
} from "./leads";

const quest = (id: string, over: Partial<OpenQuest> = {}): OpenQuest => ({
  id, title: `Quest ${id}`, summary: null, giverId: null, locationId: null, entryBeatId: `beat-${id}`, ...over,
});

describe("placeAndAbove", () => {
  // Bug caught (#1419 4a): "at or under the quest's place" read only the character's own place, so a rumour for the
  // town never reached someone in the town's inn.
  it("holds the place and every place above it", () => {
    const parents = new Map<string, string | null>([["inn", "town"], ["town", "region"], ["region", null]]);
    expect([...placeAndAbove("inn", parents)]).toEqual(["inn", "town", "region"]);
  });

  it("holds nothing for a character with no place", () => {
    expect(placeAndAbove(null, new Map()).size).toBe(0);
  });

  // Bug caught: a place that is its own ancestor (bad data) walked for ever.
  it("stops on a loop and after PLACE_STEPS steps", () => {
    expect(placeAndAbove("a", new Map([["a", "b"], ["b", "a"]])).size).toBe(2);
    const long = new Map<string, string | null>(Array.from({ length: 20 }, (_, i) => [`p${i}`, `p${i + 1}`] as [string, string]));
    expect(placeAndAbove("p0", long).size).toBe(PLACE_STEPS + 1);
  });
});

describe("offeredBy", () => {
  it("lists only the quests this character gives, and no more than the cap", () => {
    const many = Array.from({ length: MAX_OFFERED + 2 }, (_, i) => quest(`m${i}`, { giverId: "floss" }));
    const offered = offeredBy("floss", [quest("other", { giverId: "bren" }), quest("none"), ...many]);
    expect(offered.map((q) => q.id)).toEqual(many.slice(0, MAX_OFFERED).map((q) => q.id));
  });
});

describe("rumourCandidates", () => {
  const here = new Set(["town"]);
  const base = { characterId: "floss", inPlay: new Set<string>(), here };
  const at = (id: string, over: Partial<OpenQuest> = {}) => quest(id, { locationId: "town", ...over });

  it("takes a quest at the character's place or above it", () => {
    expect(rumourCandidates({ ...base, quests: [at("a"), quest("b", { locationId: "elsewhere" })] }).map((q) => q.id)).toEqual(["a"]);
  });
  // Bug caught: a rumour about work the party already took up was passed on as if it were new.
  it("skips a quest in play", () => {
    expect(rumourCandidates({ ...base, quests: [at("a")], inPlay: new Set(["a"]) })).toEqual([]);
  });
  // Bug caught: the character offered the same quest twice, as work and as a rumour.
  it("skips a quest this character gives itself", () => {
    expect(rumourCandidates({ ...base, quests: [at("a", { giverId: "floss" })] })).toEqual([]);
  });
  it("skips a quest with no place or no entry beat", () => {
    expect(rumourCandidates({ ...base, quests: [quest("a"), at("b", { entryBeatId: null })] })).toEqual([]);
  });
});

describe("rumoursHeard", () => {
  // Bug caught: a beat's other text, or an empty rumour, reached a character.
  it("gives the rumour's own words, skips a blank one and stops at the cap", () => {
    const quests = Array.from({ length: MAX_RUMOURS + 2 }, (_, i) => quest(`q${i}`));
    const texts = new Map(quests.map((q, i) => [q.entryBeatId as string, i === 0 ? "   " : `Talk ${i}`]));
    expect(rumoursHeard(quests, texts)).toEqual(["Talk 1", "Talk 2", "Talk 3"]);
  });
});

describe("leadsSection", () => {
  it("is empty with nothing to tell", () => {
    expect(leadsSection({ offered: [], rumours: [] })).toBe("");
  });
  it("says a quest the party took up has been taken up, and offers the work in the character's own words", () => {
    const text = leadsSection({
      offered: [{ ...quest("a", { title: "The rats", summary: "Clear the cellar." }), takenUp: true }, { ...quest("b", { title: "The bell" }), takenUp: false }],
      rumours: ["They say the bell rings at night."],
    });
    expect(text).toContain("Work you can offer");
    expect(text).toContain("The rats: Clear the cellar. (the party has already taken this up)");
    expect(text).toContain("- The bell\n");
    expect(text).toContain("own words");
    expect(text).toContain("Talk you have heard");
    expect(text).toContain("- They say the bell rings at night.");
  });
});
