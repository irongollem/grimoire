import { describe, expect, it } from "vitest";
import { fractionOfPoint, keptPins, placedAt, reconciledPins, shownPins, withoutPlace, type ChildPlace, placeOn, pinNote } from "@/mapwright/lib/place/pins";
import type { Point } from "@/mapwright/public/types";
import { MAX_COORD } from "@/mapwright/public/lockShape";
import type { TownPinKind } from "@/mapwright/public/town";
import type { Pin, View } from "@/mapwright/public/types";
import type { MapPin } from "@/types/location.types";

const VIEW: View = { cx: 100, cy: 0, width: 1600 };
const inn: ChildPlace = { id: "inn", name: "The Gull", location_type: "inn", image_url: "sigil.webp" };
const pin = (placeId: string, x: number, y: number): Pin<TownPinKind> => ({ id: `p-${placeId}`, kind: "place", x, y, locationId: placeId });
const mapPin = (placeId: string, x: number, y: number, visible = true): MapPin => ({
  child_location_id: placeId,
  child_name: placeId,
  child_type: "inn",
  child_image_url: null,
  x,
  y,
  visible_to_players: visible,
});

describe("shownPins", () => {
  const shown = (over: Partial<Parameters<typeof shownPins>[0]>) =>
    shownPins({ recipePins: [], rowPins: [], removed: new Set(), places: [inn], storedView: VIEW, view: VIEW, ...over });

  it("shows an Atlas pin where the kept picture has it, though the sheet is now framed elsewhere", () => {
    // Bug: an Atlas pin drawn at the same fraction of a new frame, so it seems to slide over the town.
    const [only] = shown({ rowPins: [mapPin("mill", 0.75, 0.5)], view: { cx: 0, cy: 0, width: 400 } });
    expect(only.at).toEqual([500, 0]);
  });

  it("keeps a pin on the same spot of the sheet where no rolled picture says where it was", () => {
    const [only] = shown({ rowPins: [mapPin("mill", 0.75, 0.5)], storedView: null, view: { cx: 0, cy: 0, width: 400 } });
    expect(only.at).toEqual([100, 0]);
  });

  it("prefers where the DM just put it, and drops what they took off", () => {
    // Bug: a moved pin drawn twice, or a removed one coming back from the row.
    const rowPins = [mapPin("inn", 0.5, 0.5), mapPin("mill", 0.75, 0.5)];
    expect(shown({ rowPins, recipePins: [pin("inn", 30, 40)], removed: new Set(["mill"]) })).toEqual([
      { placeId: "inn", name: "The Gull", at: [30, 40] },
    ]);
  });

  it("draws nothing for a recipe pin whose place is gone", () => {
    // Bug: a nameless pin standing for a deleted place, which nothing can take off.
    expect(shown({ recipePins: [pin("gone", 30, 40)] })).toEqual([]);
  });
});

describe("placedAt and withoutPlace", () => {
  it("holds a pin inside what the recipe can store", () => {
    // Bug: one wild coordinate making the parser drop the pin when the map is reopened.
    expect(placedAt([], "inn", [1e9, -1e9], "n", MAX_COORD)[0]).toMatchObject({ x: MAX_COORD, y: -MAX_COORD });
  });

  it("moves a child's own pin and never gives it a second", () => {
    // Bug: two constraints for one place, each pulling roads to it.
    const once = placedAt([], "inn", [10.04, 20], "new", MAX_COORD);
    expect(once).toEqual([{ id: "new", kind: "place", x: 10, y: 20, locationId: "inn" }]);
    expect(placedAt(once, "inn", [50, 60], "other", MAX_COORD)).toEqual([{ id: "new", kind: "place", x: 50, y: 60, locationId: "inn" }]);
    expect(withoutPlace(once, "inn")).toEqual([]);
  });
});

describe("reconciledPins", () => {
  const at = fractionOfPoint([300, -200], VIEW);

  it("leaves pins alone that agree, rounding and all", () => {
    // Bug: every open nudging pins by a rounding error, reshaping the town and calling it unsaved.
    expect(reconciledPins([pin("inn", 300, -200)], [mapPin("inn", at.x, at.y)], VIEW, MAX_COORD)).toBeNull();
  });

  it("follows a pin dragged in the Atlas and lets go of one taken off there", () => {
    const moved = reconciledPins([pin("inn", 300, -200), pin("mill", 0, 0)], [mapPin("inn", 0.5, 0.5)], VIEW, MAX_COORD);
    expect(moved).toEqual([pin("inn", 100, 0)]);
  });

  it("keeps a pin that was put on the sheet's edge because it lay beyond it", () => {
    // Bug: a clamped pin pulling the recipe's pin in to the edge of the sheet.
    const far = pin("inn", 2000, 0);
    expect(reconciledPins([far], [mapPin("inn", 1, 0.5)], VIEW, MAX_COORD)).toBeNull();
  });
});

describe("keptPins", () => {
  const kept = (over: Partial<Parameters<typeof keptPins>[0]>) =>
    keptPins({ carried: [], recipePins: [], removed: new Set(), places: [inn], revealed: new Set(), view: VIEW, ...over });

  it("writes a newly placed child with its name and sigil, where the new view shows it", () => {
    // Bug: a placed pin that never reaches the Atlas, or reaches it without a name.
    expect(kept({ recipePins: [pin("inn", 500, 0)], revealed: new Set(["inn"]) }).pins).toEqual([
      { child_location_id: "inn", child_name: "The Gull", child_type: "inn", child_image_url: "sigil.webp", x: 0.75, y: 0.5, visible_to_players: true },
    ]);
  });

  it("hides the new pin of a place the players have not been shown", () => {
    // Bug: a secret place's name reaching players the moment the map is shared.
    expect(kept({ recipePins: [pin("inn", 500, 0)] }).pins.map((p) => p.visible_to_players)).toEqual([false]);
  });

  it("moves a pin already there without showing players a hidden one", () => {
    // Bug: re-placing a secret place making it visible to players.
    const out = kept({ carried: [mapPin("inn", 0.1, 0.1, false)], recipePins: [pin("inn", 100, 0)] });
    expect(out.pins).toEqual([{ ...mapPin("inn", 0.5, 0.5, false) }]);
  });

  it("leaves out what was taken off and counts a pin beyond the sheet", () => {
    const out = kept({ carried: [mapPin("mill", 0.5, 0.5)], removed: new Set(["mill"]), recipePins: [pin("inn", 5000, 0)] });
    expect(out.pins.map((p) => [p.child_location_id, p.x])).toEqual([["inn", 1]]);
    expect(out.clamped).toBe(1);
  });
});

describe("placeOn", () => {
  it("never takes a district's pin for the building it stands on (bug: a district offered instead of a new place)", () => {
    const target = { at: [0, 0] as Point, rings: [] };
    const pins = [{ placeId: "ward", name: "The Wards", at: [0, 0] as Point }];
    const ward: ChildPlace = { id: "ward", name: "The Wards", location_type: "district", image_url: null };
    expect(placeOn(target, pins, [ward])).toBeNull();
    expect(placeOn(target, pins, [{ ...ward, location_type: "inn" }])).toBe("ward");
  });
});

describe("a land's pins", () => {
  const LAND_MAX = 400_000;
  const view = { cx: 0, cy: 0, width: 640_000 };
  const city = { id: "p", kind: "city" as const, x: 100_000, y: 0, locationId: "inn" };

  it("keep a distance a town could not hold (bug: a land's pin dragged in to 20 km)", () => {
    expect(placedAt([city], "inn", [200_000, 0], "n", LAND_MAX)).toEqual([{ ...city, x: 200_000 }]);
    expect(reconciledPins([city], [mapPin("inn", 0.75, 0.5)], view, LAND_MAX)).toEqual([{ ...city, x: 160_000 }]);
  });
});

describe("pinNote", () => {
  it.each([
    ["house-in-water", "stands in water"],
    ["house-in-lock", "A lock holds"],
    ["house-unplaced", "is on that spot"],
    ["pin-in-water", "pin stands in the water"],
  ] as const)("says %s of its own pin only (bug: a house left out with no word why)", (kind, said) => {
    expect(pinNote([{ kind, ref: "h1" }], "h1")).toContain(said);
    expect(pinNote([{ kind, ref: "h2" }], "h1")).toBeNull();
  });

  it("says nothing of a note that is not about a pin's standing", () => {
    expect(pinNote([{ kind: "gate-unmet", ref: "h1" }], "h1")).toBeNull();
  });
});
