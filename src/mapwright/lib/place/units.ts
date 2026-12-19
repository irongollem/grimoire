/** The unit a rolled map is drawn and measured in, to and from the place's `map_scale` (#1456). */
import { parseMapScale } from "@/lib/locations/mapScale";

export type ScreenUnits = "feet" | "metres";

export const screenUnits = (mapScale: unknown): ScreenUnits => (parseMapScale(mapScale)?.unit === "km" ? "metres" : "feet");

export const scaleUnit = (units: ScreenUnits): "km" | "mi" => (units === "metres" ? "km" : "mi");
