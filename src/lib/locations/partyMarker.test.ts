import { describe, expect, it } from "vitest";
import type { MapPin } from "@/types/location.types";
import { partyMarkerPin } from "./partyMarker";

const pin = (id: string, visible = true): MapPin => ({
  child_location_id: id, child_name: id, child_type: "building", child_image_url: null, x: 0.5, y: 0.5, visible_to_players: visible,
});
// town (the map) > hall (pinned) > cellar (unpinned) > vault (unpinned); alley is pinned but outside the hall.
const parents: Record<string, string | null> = { hall: "town", cellar: "hall", vault: "cellar", alley: "town", town: null, far: "elsewhere" };
const parentOf = (id: string) => parents[id] ?? null;
const pins = [pin("hall"), pin("alley")];

describe("partyMarkerPin", () => {
  it("stands on the pin of the place the party is at", () => {
    expect(partyMarkerPin("alley", pins, parentOf)?.child_location_id).toBe("alley");
  });
  it("climbs from a room beneath a pinned place to that place, not to a pin elsewhere", () => {
    expect(partyMarkerPin("vault", pins, parentOf)?.child_location_id).toBe("hall");
  });
  it("is absent when the party is at the map's own place, which has no pin on its own map", () => {
    expect(partyMarkerPin("town", pins, parentOf)).toBeNull();
  });
  it("is absent when the party is under nothing on this map", () => {
    expect(partyMarkerPin("far", pins, parentOf)).toBeNull();
    expect(partyMarkerPin(null, pins, parentOf)).toBeNull();
  });
  it("is absent, and does not climb on to a higher pin, when reveal refuses the pin the party stands on", () => {
    const nested = [pin("hall"), pin("cellar", false)];
    expect(partyMarkerPin("vault", nested, parentOf, (p) => p.visible_to_players)).toBeNull();
  });
  it("does not loop on a parent cycle", () => {
    expect(partyMarkerPin("a", pins, (id) => (id === "a" ? "b" : "a"))).toBeNull();
  });
});
