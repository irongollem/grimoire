/*
 * What a child place on a land can be marked as (#1456): the land's pin kinds, in the order offered.
 */
import type { LandPinKind } from "@/mapwright/public/land";

export const LAND_PIN_CHOICES: readonly { value: LandPinKind; label: string }[] = [
  { value: "place", label: "Place" },
  { value: "capital", label: "Capital" },
  { value: "city", label: "City" },
  { value: "pass", label: "Pass" },
  { value: "ruin", label: "Ruin" },
];
