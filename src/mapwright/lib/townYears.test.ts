import { describe, expect, it } from "vitest";
import { MAX_YEAR, momentAt, soulsSaid, timelineOf } from "@/mapwright/lib/townYears";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

const PLACE = { id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null } as const;

const line = timelineOf({ today: 1492, eraStart: null, peak: 2800, founded: 1290, declineSince: 1472 });

describe("timelineOf", () => {
  it.each([
    [90, 1452],
    [600, 1402],
    [2800, 1292],
    [12000, 1092],
  ])("proposes a founding year from a size of %i (bug: the bands swapped)", (peak, founded) => {
    expect(timelineOf({ today: 1492, eraStart: null, peak }).founded).toBe(founded);
  });

  it("takes the DM's year over the Atlas's, and the Atlas's over a proposal (bug: the order reversed)", () => {
    expect(timelineOf({ today: 1492, eraStart: 1300, peak: 2800, founded: 1200 })).toMatchObject({ founded: 1200, source: "chosen" });
    expect(timelineOf({ today: 1492, eraStart: 1300, peak: 2800 })).toMatchObject({ founded: 1300, source: "atlas" });
  });

  it("bounds a founding year at the years the recipe keeps (bug: era_start -2e9 made a slider of two billion years)", () => {
    expect(timelineOf({ today: 1492, eraStart: -2_000_000_000, peak: 2800 }).founded).toBe(-MAX_YEAR);
    expect(timelineOf({ today: 1492, eraStart: null, peak: 2800, founded: -2_000_000_000 }).founded).toBe(-MAX_YEAR);
  });

  it("keeps the founding and the decline inside the years there are (bug: a slider whose minimum is past today)", () => {
    expect(timelineOf({ today: 1492, eraStart: 1600, peak: 90 })).toMatchObject({ founded: 1492, since: 1492 });
    expect(timelineOf({ today: 1492, eraStart: null, peak: 90, declineSince: 1000 }).since).toBe(1452);
  });

  it("counts back the town's own age where the calendar is under 100 years old (bug: no history at year 1)", () => {
    expect(timelineOf({ today: 1, eraStart: null, peak: 2800 })).toMatchObject({ founded: -199, source: "young", since: -19 });
    expect(timelineOf({ today: 100, eraStart: null, peak: 90 })).toMatchObject({ founded: 60, source: "young" });
  });

  it("holds a proposal at year 1 from the hundredth year behind today (bug: the boundary off by one)", () => {
    expect(timelineOf({ today: 101, eraStart: null, peak: 2800 })).toMatchObject({ founded: 1, source: "first" });
    expect(timelineOf({ today: 201, eraStart: null, peak: 2800 })).toMatchObject({ founded: 1, source: "proposed" });
  });

  it("leaves a young calendar's typed founding and start year as years (bug: a typed year recounted)", () => {
    expect(timelineOf({ today: 5, eraStart: null, peak: 90, founded: 2 })).toMatchObject({ founded: 2, source: "chosen" });
    expect(timelineOf({ today: 5, eraStart: 3, peak: 90 })).toMatchObject({ founded: 3, source: "atlas" });
  });

  it("leaves a year before 1 where the campaign is already dated before it, or somebody said it", () => {
    expect(timelineOf({ today: -50, eraStart: null, peak: 90 })).toMatchObject({ founded: -90, source: "proposed" });
    expect(timelineOf({ today: 100, eraStart: -30, peak: 2800 })).toMatchObject({ founded: -30, source: "atlas" });
  });

  it("dates an undated decline twenty years back", () => {
    expect(timelineOf({ today: 1492, eraStart: null, peak: 2800 }).since).toBe(1472);
  });
});

describe("momentAt", () => {
  it("is today for no year and for today itself (bug: today's drawing replaced by a computed one)", () => {
    expect(momentAt(null, line, 2800, "waning")).toBeNull();
    expect(momentAt(1492, line, 2800, "none")).toBeNull();
  });

  // Founded at 60 souls, 2800 today, halfway through 202 years.
  it.each([
    ["steady", 1430],
    ["early", 2115],
    ["late", 745],
  ] as const)("grows %s", (growth, population) => {
    expect(momentAt(1391, { ...line, growth }, 2800, "none")?.population).toBe(population);
  });

  it("starts at the first houses", () => {
    expect(momentAt(1290, line, 2800, "none")?.population).toBe(60);
  });

  it("draws the town whole before its decline, and fallen from that year on (bug: ruins before they fell)", () => {
    expect(momentAt(1471, line, 2800, "ruined")?.decline).toBe("none");
    expect(momentAt(1472, line, 2800, "ruined")).toEqual({ population: 2800, decline: "ruined" });
  });

  it("stops growing the year the decline begins (bug: a town still growing while it wanes)", () => {
    expect(momentAt(1381, line, 2800, "waning")?.population).toBe(1430);
    expect(momentAt(1391, line, 2800, "none")?.population).toBe(1430);
  });
});

describe("soulsSaid", () => {
  it("counts fewer the further a place has fallen, to two figures", () => {
    expect(soulsSaid(2790, "waning")).toBe(2230);
    expect(soulsSaid(2790, "none")).toBe(2790);
    expect(soulsSaid(2790, "ruined")).toBe(1060);
    expect(soulsSaid(2790, "abandoned")).toBe(220);
    expect(soulsSaid(60, "waning")).toBe(48);
  });
});

describe("MAX_YEAR", () => {
  it("is the farthest year the recipe's reader keeps (bug: a typed year dropped on reload)", () => {
    const stored = (founded: number) => parsePlaceRecipe({ ...startingRecipe(PLACE), founded })?.founded;
    expect(stored(-MAX_YEAR)).toBe(-MAX_YEAR);
    expect(stored(-MAX_YEAR - 1)).toBeUndefined();
  });
});
