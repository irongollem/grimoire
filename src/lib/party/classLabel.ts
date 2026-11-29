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

/**
 * Levels spent: the sum of the character's class rows, 0 for none. What proficiency, hit dice, spells and class
 * features follow. The character's level (`member.level`) adds the levels it holds unspent (`unspent_levels`).
 */
export function levelsSpent(rows: readonly Pick<ClassLabelRow, "levels">[] | null | undefined): number {
  return (rows ?? []).reduce((sum, c) => sum + c.levels, 0);
}

/**
 * The level a character fights at: the levels it has spent, at least 1. A level held unspent adds nothing in a fight,
 * and a character with no class yet still fights as a level-1 one rather than counting for nothing. Encounter
 * difficulty and the encounter generator's prompt both read it, so the two never disagree about a party's strength.
 */
export function fightLevel(rows: readonly Pick<ClassLabelRow, "levels">[] | null | undefined): number {
  return Math.max(1, levelsSpent(rows));
}
