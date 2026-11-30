import type { PlayerSheets } from "@/rules/fight/playerSheet";

/** A `PlayerSheets` fixture: what the test states, and no features held unless it says so (`features` is required of the real thing, so a loader that forgets it fails to compile). */
export function sheetsOf(sheets: Omit<PlayerSheets, "features"> & { features?: PlayerSheets["features"] }): PlayerSheets {
  return { features: {}, ...sheets };
}
