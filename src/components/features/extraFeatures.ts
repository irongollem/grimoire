import type { Json } from "@/types/database.generated";
import { grantedFeatureIdsOf } from "@/rules/features/characterFeatures";

/** `class_choices` with this feature given to the character; every other key is kept, and a feature already given is not listed twice. */
export function withGrantedFeature(classChoices: Record<string, Json | undefined>, featureId: string): Record<string, Json | undefined> {
  const ids = grantedFeatureIdsOf(classChoices);
  if (ids.includes(featureId)) return classChoices;
  return { ...classChoices, granted_features: [...ids, featureId] };
}

/** `class_choices` with this feature taken away; an emptied list is removed, and every other key is kept. */
export function withoutGrantedFeature(classChoices: Record<string, Json | undefined>, featureId: string): Record<string, Json | undefined> {
  const { granted_features: _old, ...rest } = classChoices;
  const ids = grantedFeatureIdsOf(classChoices).filter((id) => id !== featureId);
  return ids.length === 0 ? rest : { ...rest, granted_features: ids };
}

/** A `?returnTo=` that is a path of this app and nothing else: an address with a host (`//host`, `https://host`) is never followed. */
export function returnPathOf(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : null;
}
