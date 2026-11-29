import type { ClassFeature } from "@/types/feature.types";
import type { RulesetKey } from "@/types/ruleset.types";

/** A class as the Replaces field needs it: its name and the feature ids its table lists per level. */
export interface ClassTable {
  class_name: string;
  features: Record<string, string[]>;
  ruleset?: RulesetKey | null;
}

export interface ReplaceableFeature {
  /** `conceptual_key`, the value stored in `mechanics.replaces`. */
  key: string;
  label: string;
  level: number;
}

function inEdition(row: { ruleset?: RulesetKey | null }, ruleset: RulesetKey): boolean {
  return row.ruleset === undefined || row.ruleset === null || row.ruleset === ruleset;
}

/** Names of the classes of this edition, once each (a system and a custom class may share a name). */
export function classNames(classes: readonly ClassTable[], ruleset: RulesetKey): string[] {
  return [...new Set(classes.filter((c) => inEdition(c, ruleset)).map((c) => c.class_name))].sort((a, b) => a.localeCompare(b));
}

/**
 * The features a class's table lists, of this edition and with a key to point at:
 * what an optional feature of that class may replace. An optional feature is
 * never itself a target, and a feat is not a class feature.
 */
export function replaceableFeatures(
  classes: readonly ClassTable[],
  className: string,
  features: readonly ClassFeature[],
  ruleset: RulesetKey,
): ReplaceableFeature[] {
  const byId = new Map(features.map((f) => [f.id, f]));
  const out = new Map<string, ReplaceableFeature>();
  for (const cls of classes) {
    if (cls.class_name !== className || !inEdition(cls, ruleset)) continue;
    for (const [level, ids] of Object.entries(cls.features)) {
      for (const id of ids) {
        const f = byId.get(id);
        if (!f || f.kind !== "feature" || !f.conceptual_key || !inEdition(f, ruleset) || f.mechanics?.replaces !== undefined) continue;
        const at = Number(level);
        const seen = out.get(f.conceptual_key);
        if (seen && seen.level <= at) continue;
        out.set(f.conceptual_key, { key: f.conceptual_key, label: f.name, level: at });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.level - b.level || a.label.localeCompare(b.label));
}

/** The class whose table lists the feature with this key, so an existing value opens on its class. */
export function classHoldingKey(
  classes: readonly ClassTable[],
  key: string,
  features: readonly ClassFeature[],
  ruleset: RulesetKey,
): string | null {
  return classNames(classes, ruleset).find((name) => replaceableFeatures(classes, name, features, ruleset).some((f) => f.key === key)) ?? null;
}
