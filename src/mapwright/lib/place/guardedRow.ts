/*
 * The part of a place's row that a new map picture overwrites (#1456), read again before the write so that it only
 * goes over the row the DM was looking at. Keep and the AI finish share it.
 */
import { supabase } from "@/lib/supabase";
import { offersGeneratedMap, parseMapRecipe } from "@/mapwright/public/placeRecipe";
import type { Location } from "@/types/location.types";

/** What a write overwrites, and what decides whether a place takes a rolled map at all. */
export const GUARDED = [
  "map_url",
  "map_recipe",
  "map_scale",
  "map_pins",
  "map_motion",
  "grid_calibration",
  "is_battle_map",
  "map_layer_url",
  "map_layer_stand_url",
  "source_map_id",
  "plan_size",
  "location_type",
] as const;

export type GuardedRow = Pick<Location, (typeof GUARDED)[number]>;
export type FreshRow = GuardedRow & Pick<Location, "id" | "name" | "updated_at">;

/** The place is not what the DM was looking at any more; the screen offers to load it again. */
export class PlaceChanged extends Error {}

/** Why the row no longer is the one opened, or null when it still is. */
export function whatChanged(opened: GuardedRow, now: GuardedRow): string | null {
  if (now.map_url !== opened.map_url) return "This place's picture was changed elsewhere.";
  const recipeOf = (row: GuardedRow) => JSON.stringify(parseMapRecipe(row.map_recipe));
  if (recipeOf(now) !== recipeOf(opened)) return "Someone else kept a different map for this place.";
  const moved = GUARDED.some((key) => key !== "map_recipe" && JSON.stringify(now[key]) !== JSON.stringify(opened[key]));
  return moved || !offersGeneratedMap(now) ? "This place was changed elsewhere." : null;
}

export async function readRow(id: string): Promise<FreshRow> {
  const { data, error } = await supabase
    .from("locations")
    .select(["id", "name", "updated_at", ...GUARDED].join(", "))
    .eq("id", id)
    .single()
    .overrideTypes<FreshRow, { merge: false }>();
  if (error) throw error;
  return data;
}
