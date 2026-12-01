import { describe, expect, it } from "vitest";
import { arrivalSummary, levelSentence, linkLabel, ordinalWord, revealedWhen } from "./arrivalCopy";

describe("linkLabel", () => {
  // Bug caught: the first word alone, which made Captain Oda Fenn "Read about Captain".
  it("reads about a person by their first name", () => {
    expect(linkLabel("npc", "Captain Oda Fenn")).toBe("Read about Captain Oda Fenn");
  });
  // Bug caught: a person whose name the DM keeps back was "Read about Someone".
  it("names nobody who has no name yet", () => {
    expect(linkLabel("npc", null)).toBe("Read more");
  });
  // Bug caught: "The Salt Widow" became "Read about The".
  it("keeps a name that opens with an article whole", () => {
    expect(linkLabel("npc", "The Salt Widow")).toBe("Read about The Salt Widow");
  });
  it("sends a place to the Atlas", () => {
    expect(linkLabel("location", "The Ferry Steps")).toBe("Open in the Atlas");
  });
});

describe("arrivalSummary", () => {
  // Bug caught: "1 people" or a summary that lost the place.
  it("counts by kind, in order of first appearance, with the right plural", () => {
    expect(arrivalSummary(["npc", "npc", "location", "npc"])).toBe("3 people, 1 place");
  });
});

describe("level words", () => {
  it("spells the ordinal", () => {
    expect([ordinalWord(2), ordinalWord(5), ordinalWord(20)]).toEqual(["second", "fifth", "twentieth"]);
  });
  // Bug caught: "A eighth level".
  it("uses 'An' before eighth, eleventh and eighteenth only", () => {
    expect(levelSentence(5)).toBe("A fifth level is yours to spend.");
    expect([8, 11, 18].map((n) => levelSentence(n).slice(0, 2))).toEqual(["An", "An", "An"]);
    expect(levelSentence(12).slice(0, 2)).toBe("A ");
  });
});

describe("revealedWhen", () => {
  const now = new Date("2026-12-03T12:00:00");
  // Bug caught: Return's "Person, Thursday" showed a relative "2 days ago".
  it("names the weekday inside the week", () => {
    expect(revealedWhen("2026-12-01T10:00:00", now)).toBe("Tuesday");
  });
  // Bug caught: a reveal from three weeks ago read "Tuesday", which is also this week's Tuesday.
  it("gives a date once the weekday would be ambiguous", () => {
    expect(revealedWhen("2026-11-10T10:00:00", now)).not.toBe("Tuesday");
  });
});
