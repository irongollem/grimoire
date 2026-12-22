/**
 * A district that is a window on its town's map (#1456), with two places pinned inside it. The town's picture is 10
 * miles wide and the pins a quarter of that apart, so they are 2.5 mi apart. The window has no columns of its own
 * to read: its pins and scale exist only as shown.
 */
import type { MapPin } from "@/types/location.types";

const MILE = 1609.344;
const pin = (id: string, x: number): MapPin => ({ child_location_id: id, child_name: id, child_type: "building", child_image_url: null, x, y: 0.5, visible_to_players: true });

export const windowTown = {
  id: "town",
  parent_id: null,
  location_type: "town",
  name: "Harmere",
  map_url: "harmere.webp",
  map_scale: null,
  map_recipe: { maker: "town", hand: "quill", paint: "flat", town: { seed: 1 }, keptView: { cx: 0, cy: 0, width: 10 * MILE } },
  map_pins: [pin("brightwater", 0.375), pin("saltmarsh", 0.625)],
};

export const quayWindow = {
  id: "quay",
  campaign_id: "c1",
  parent_id: "town",
  location_type: "district",
  name: "Quay",
  map_url: null,
  map_layer_url: null,
  map_scale: null,
  map_pins: [] as MapPin[],
  map_recipe: { maker: "window", window: { cx: 0, cy: 0, width: 5 * MILE } },
};
