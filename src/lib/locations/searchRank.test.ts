import { describe, expect, it } from "vitest";
import { rankLocationMatches } from "./searchRank";
import type { LocationSummary } from "@/types/location.types";

function place(name: string, over: Partial<LocationSummary> = {}): LocationSummary {
  return { id: name, name, location_type: "building", tags: [], parent_id: null, ...over } as LocationSummary;
}

const names = (locations: LocationSummary[], term: string, textIds: string[] = [], type = "all") =>
  rankLocationMatches(locations, { term, type, textIds: new Set(textIds) }).map((m) => m.loc.name);

describe("rankLocationMatches", () => {
  it("puts a name that answers the term above an earlier-lettered weaker match", () => {
    // Named so that plain A to Z order is the exact reverse of the wanted one.
    const locations = [
      place("Abbey"),
      place("Bakery", { tags: ["Tea"] }),
      place("Cheapsteak Row"),
      place("Dawn Tea Rooms"),
      place("Teahouse"),
      place("Tea"),
    ];
    expect(names(locations, "tea", ["Abbey"])).toEqual([
      "Tea",
      "Teahouse",
      "Dawn Tea Rooms",
      "Cheapsteak Row",
      "Bakery",
      "Abbey",
    ]);
  });

  it("sorts A to Z inside one tier", () => {
    expect(names([place("Tea Yard"), place("Tea Court")], "tea")).toEqual(["Tea Court", "Tea Yard"]);
  });

  it("does not read the letter after an apostrophe as the start of a word", () => {
    expect(names([place("Bob's"), place("Zed Spire")], "s")).toEqual(["Zed Spire", "Bob's"]);
  });

  it.each(["The 'Teapot' Inn", "The \u2018Teapot\u2019 Inn", "'Teapot' Inn"])(
    "reads a quoted word as the start of a word: %s",
    (quoted) => {
      expect(names([place("Asteaway"), place(quoted)], "tea")).toEqual([quoted, "Asteaway"]);
    },
  );

  it("counts a later word after a hyphen", () => {
    expect(names([place("Asteaway"), place("Salt-Tea")], "tea")).toEqual(["Salt-Tea", "Asteaway"]);
  });

  it("flags only a place whose text alone matched", () => {
    const matches = rankLocationMatches([place("Teahouse"), place("Abbey"), place("Quay")], {
      term: "tea",
      type: "all",
      textIds: new Set(["Teahouse", "Abbey"]),
    });
    expect(matches.map((m) => [m.loc.name, m.textOnly])).toEqual([
      ["Teahouse", false],
      ["Abbey", true],
    ]);
  });

  it("applies the type filter before matching", () => {
    const locations = [place("Tea"), place("Tea Town", { location_type: "town" })];
    expect(names(locations, "tea", ["Tea"], "town")).toEqual(["Tea Town"]);
  });

  it("lists everything of the type A to Z with no term", () => {
    expect(names([place("Quay"), place("Abbey")], "  ")).toEqual(["Abbey", "Quay"]);
  });
});
