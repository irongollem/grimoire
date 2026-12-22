import { describe, expect, it } from "vitest";
import type { MapPin } from "@/types/location.types";
import { atlasRoute } from "./atlasRoute";

const pin = (id: string, x: number): MapPin => ({ child_location_id: id, child_name: id, child_type: "city", child_image_url: null, x, y: 0.5, visible_to_players: true });
const home = pin("home", 0.1);
const far = pin("far", 0.9);

describe("atlasRoute", () => {
  it("joins the party's pin to the selected place's own pin", () => {
    expect(atlasRoute("home", home, "far", [home, far])).toEqual({ from: home, to: far, partyPlaceId: "home", destinationId: "far" });
  });
  // Bug caught: a line from the party to itself when its own place is selected.
  it("draws nothing when the selection is the party's place", () => {
    expect(atlasRoute("home", home, "home", [home, far])).toBeNull();
  });
  // Bug caught: a line to a corner, because a selected place with no pin here got a made-up end.
  it("draws nothing when the selection is not pinned on this map, or nothing is selected", () => {
    expect(atlasRoute("home", home, "elsewhere", [home, far])).toBeNull();
    expect(atlasRoute("home", home, null, [home, far])).toBeNull();
  });
  // Bug caught: a line from the flag that stands on a pin to that same pin, when the party is in a room beneath it.
  it("draws nothing when the party's flag stands on the selected pin", () => {
    expect(atlasRoute("room", far, "far", [home, far])).toBeNull();
  });
  it("draws nothing when the party is not on this map", () => {
    expect(atlasRoute("home", null, "far", [home, far])).toBeNull();
  });
});
