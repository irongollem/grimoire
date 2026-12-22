/**
 * The tools of the map on screen (#1460, README "Behaviour the frames cannot show"): one list, read by the desk's map
 * bar and by the phone's "…" menu, so the two can never offer different tools. Which tools a map has is the table's
 * to say (an own map: Measure, Grid, Pins; a borrowed one: Measure; a site plan and the stand-in: none of these).
 */
import type { Component } from "vue";
import { IconHash, IconPin, IconRuler } from "@/lib/icons";
import type { MapTool } from "@/lib/locations/mapTool";

export interface MapToolDef {
  id: MapTool;
  /** The word on the desk's bar button; none for a tool that is an icon there. */
  barLabel: string | null;
  /** The row in the phone's menu (frame 30). */
  menuLabel: string;
  tooltip: string;
  icon: Component;
}

/** In bar order. */
const TOOLS: readonly MapToolDef[] = [
  { id: "measure", barLabel: "Measure", menuLabel: "Measure", tooltip: "Measure a route", icon: IconRuler },
  { id: "grid", barLabel: null, menuLabel: "Line up the grid", tooltip: "Line up the grid", icon: IconHash },
  { id: "pins", barLabel: "Pins", menuLabel: "Place pins", tooltip: "Place pins", icon: IconPin },
];

export function mapToolsFor(has: { measure: boolean; grid: boolean; pins: boolean }): MapToolDef[] {
  return TOOLS.filter((tool) => has[tool.id]);
}
