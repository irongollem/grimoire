import { computed, type MaybeRefOrGetter } from "vue";
import { useClassDefinitionsByIds } from "@/composables/rules/useClassDefinitionsByIds";
import { hitDieForClassRow, type HitDieDefinitions } from "@/rules/classHitDie";
import type { CharacterClass } from "@/types/multiclass.types";

/**
 * The loaded class definitions in the shape `hitDieForClassRow` reads, so the
 * rest dialog and the character header resolve a hit die the same way: from
 * the definition a class row is pinned to. The definitions are read by the rows'
 * own ids, not out of an edition-filtered list, so another edition's class still
 * has its die.
 */
export function useClassHitDice(rows: MaybeRefOrGetter<readonly CharacterClass[] | undefined>) {
  const { definitions: loadedDefinitions } = useClassDefinitionsByIds(rows);
  const definitions = computed<HitDieDefinitions>(() => ({
    system: loadedDefinitions.value.system,
    custom: loadedDefinitions.value.custom,
  }));
  const hitDieOf = (row: Pick<CharacterClass, "class_definition_id" | "class_definition_kind">) =>
    hitDieForClassRow(row, definitions.value);
  return { hitDieOf };
}
