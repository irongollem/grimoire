/*
 * The land's drawing job from the bench's address (#1456, story 10): what `MapwrightDevView` hands the renderer
 * when `maker=land`. Kept beside `devQuery.ts` so the view stays about the page.
 */
import type { LandRenderJob } from "@/mapwright/public/inkClient";
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import type { DevState } from "@/mapwright/views/devQuery";

export function landJobOf(
  of: DevState,
  ratio: number,
  output: "bitmap" | "png",
  quality: "draft" | "final",
): Omit<LandRenderJob, "kind"> {
  return {
    recipe: {
      seed: of.seed,
      strokes: of.strokes,
      pins: of.pins,
      landmass: of.landmass,
      broken: of.broken,
      climate: of.climate,
      growth: of.growth,
      settled: of.settled,
      rugged: of.rugged,
      wet: of.wet,
      wooded: of.wooded,
      realms: of.realms,
      contested: of.contested,
      holds: [],
      edits: [],
    },
    options: {
      hand: of.hand,
      paint: of.paint,
      culture: of.culture,
      mood: { light: of.light, season: of.season, water: of.water },
      zoning: of.zoning,
      decline: of.decline,
      ...(of.cause && { cause: of.cause }),
      units: of.units,
      labels: of.labels,
      furniture: of.furniture,
      pins: [],
      title: {},
    },
    size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
    pixelRatio: quality === "draft" ? 1 : ratio,
    view: of.view,
    output,
    quality,
  };
}
