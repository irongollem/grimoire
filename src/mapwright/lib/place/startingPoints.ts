/*
 * The named starting points of the roll screen (#1456): one click lays the ground, which is the recipe's land and
 * rivers and nothing else. Nothing records which was picked; the DM shapes on from there.
 */
import type { TownLand, TownRecipe } from "@/mapwright/public/town";

export interface StartingPoint {
  label: string;
  /** Absent is lowland with no sea. */
  land?: TownLand;
  /** No river at all; otherwise the seed proposes one. */
  dry?: boolean;
}

export const STARTING_POINTS: readonly StartingPoint[] = [
  { label: "River crossing" },
  // The shore well inside the sheet: at the default 700 m the quay is a speck in a corner.
  { label: "Harbour town", land: { sea: { distance: 350 } } },
  { label: "Hill fort", land: { form: "hills" }, dry: true },
  { label: "Mountain pass", land: { form: "mountains" } },
];

/** The change that puts a town on a starting point's ground; its name and roads stay its own. */
export function startingPatch(point: StartingPoint, town: TownRecipe): Pick<TownRecipe, "land" | "site"> {
  const { rivers: _rivers, coast: _coast, ...site } = town.site ?? {};
  const next = { ...site, ...(point.dry && { rivers: [] }) };
  return { land: point.land && structuredClone(point.land), site: Object.keys(next).length > 0 ? next : undefined };
}
