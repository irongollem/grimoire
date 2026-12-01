import type { PlayerSheets } from "@/rules/fight/playerSheet";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

/** A `PlayerSheets` fixture: what the test states, and no features held unless it says so (`granted` is required of the real thing, so a loader that forgets it fails to compile). */
export function sheetsOf(sheets: Omit<PlayerSheets, "granted"> & { granted?: PlayerSheets["granted"] }): PlayerSheets {
  return { granted: {}, ...sheets };
}

/** A feature as `grantedFeatures` returns it, from the part of it a test states (what the engine reads): granted by a class at `classLevel`, or to the one character. */
export function grantedOf(...features: EngineFeature[]): GrantedFeature[] {
  return features.map((f) => ({
    feature: { id: f.feature.id, name: f.feature.name } as unknown as GrantedFeature["feature"],
    mechanics: f.mechanics as FeatureMechanics,
    grant: f.classLevel === undefined
      ? { kind: "granted", atLevel: null }
      : { kind: "class", className: "Test", subclassName: null, classLevel: f.classLevel, levelsGained: [] },
    scalingValue: null,
  }));
}
