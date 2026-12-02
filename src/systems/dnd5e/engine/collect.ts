import type { Sourced } from "./effects.types.ts";
import { conditionEffects } from "./conditionEffects.ts";
import type { EngineContext, EngineFeature, EngineSubject } from "./subject.types.ts";

/** The passive effects of the features a creature holds, each sourced to its feature. */
export function featureEffects(features: readonly EngineFeature[]): Sourced[] {
  const out: Sourced[] = [];
  for (const { feature, mechanics, classLevel } of features) {
    for (const effect of mechanics.passive ?? []) {
      out.push({ effect, source: { kind: "feature", id: feature.id, label: feature.name, ...(classLevel === undefined ? {} : { classLevel }) } });
    }
  }
  return out;
}

/**
 * Every effect the creature carries, each with where it came from (#911). It reads the sources this wave can see:
 * the `mechanics.passive` of the features the creature holds (as `grantedFeatures` returns them) and its conditions,
 * plus whatever the caller hands in as `extra`. It does not decide which apply: a `when`, a `side` and a d20 filter are
 * the resolvers' business, so one collection serves every question.
 */
export function collectEffects(subject: EngineSubject, ctx: Pick<EngineContext, "ruleset">): Sourced[] {
  const out: Sourced[] = featureEffects(subject.features);
  out.push(...conditionEffects(subject.conditions, ctx.ruleset));
  if (subject.extra) out.push(...subject.extra);
  return out;
}
