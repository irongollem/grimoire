import type { CharacterClass } from "../../types/multiclass.types.ts";

/** The slice of a `character_classes` row a label reads. */
export type ClassLabelRow = Pick<
  CharacterClass,
  "class_name" | "subclass_name" | "levels" | "is_primary" | "sort_order"
>;

/** Primary class first, then by `sort_order`. The one ordering rule for a character's classes. */
export function orderedClasses<T extends Pick<ClassLabelRow, "is_primary" | "sort_order">>(
  rows: readonly T[],
): T[] {
  return [...rows].sort((a, b) => {
    if (a.is_primary && !b.is_primary) return -1;
    if (!a.is_primary && b.is_primary) return 1;
    return a.sort_order - b.sort_order;
  });
}

/**
 * What a character is, from its `character_classes` rows (the model; the
 * `party_members.class` mirror is gone): "" with no rows, "Fighter" for one
 * class ("Fighter (Champion)" with `subclass: true`), and "Fighter 4 / Wizard 3"
 * for several, where levels are what tells the classes apart and subclasses
 * are left out whatever `opts` says.
 */
export function classLabel(
  rows: readonly ClassLabelRow[] | null | undefined,
  opts: { subclass?: boolean } = {},
): string {
  const ordered = orderedClasses(rows ?? []);
  if (ordered.length === 0) return "";
  if (ordered.length === 1) {
    const only = ordered[0]!;
    return opts.subclass && only.subclass_name
      ? `${only.class_name} (${only.subclass_name})`
      : only.class_name;
  }
  return ordered.map((c) => `${c.class_name} ${c.levels}`).join(" / ");
}

/** Total level: the sum of the rows' levels, or `fallback` for a classless character (its own `party_members.level`). */
export function classLevel(
  rows: readonly Pick<ClassLabelRow, "levels">[] | null | undefined,
  fallback: number,
): number {
  if (!rows || rows.length === 0) return fallback;
  return rows.reduce((sum, c) => sum + c.levels, 0);
}
