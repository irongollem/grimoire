/** Where a population sits on a slider (#1456). */
import { MAX_SOULS, MIN_SOULS, clamp } from "@/mapwright/lib/town/params";
import { exp, ln } from "@/mapwright/lib/transcendental";

export const SLIDER_STEPS = 1000;

/** The slider runs on the logarithm of the population, so a hamlet has as much travel as a city. */
export function soulsAtSlider(position: number): number {
  const low = ln(MIN_SOULS);
  const souls = exp(low + (clamp(position, 0, SLIDER_STEPS) / SLIDER_STEPS) * (ln(MAX_SOULS) - low));
  const step = souls < 200 ? 1 : souls < 1000 ? 10 : souls < 10000 ? 50 : 100;
  return clamp(Math.round(souls / step) * step, MIN_SOULS, MAX_SOULS);
}

export function sliderAtSouls(souls: number): number {
  const low = ln(MIN_SOULS);
  return Math.round(((ln(clamp(souls, MIN_SOULS, MAX_SOULS)) - low) / (ln(MAX_SOULS) - low)) * SLIDER_STEPS);
}
