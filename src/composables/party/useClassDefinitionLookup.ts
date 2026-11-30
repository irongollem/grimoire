import { computed, type Ref } from "vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useClassDefinitionsByIds } from "@/composables/rules/useClassDefinitionsByIds";
import type { CharacterClass } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";

/**
 * A character's class rows with the class and subclass definitions each one is
 * pinned to. The Features and Wild Shape tabs need these for spell slots and
 * level-up steps; the features themselves come from `useCharacterFeatures`.
 */
export function useClassDefinitionLookup(member: Ref<PartyMember>) {
  const memberId = computed(() => member.value.id);
  const { data: characterClasses } = useCharacterClasses(memberId);
  // By the rows' own ids, never an edition-filtered list: a class of another edition than the table's still resolves.
  const { definitions } = useClassDefinitionsByIds(characterClasses);

  function classDefinitionFor(entry: CharacterClass) {
    const pool = entry.class_definition_kind === "custom" ? definitions.value.custom : definitions.value.system;
    return pool.find(definition => definition.id === entry.class_definition_id) ?? null;
  }

  function subclassDefinitionFor(entry: CharacterClass) {
    return definitions.value.subclasses.find(definition => definition.id === entry.subclass_definition_id) ?? null;
  }

  return { characterClasses, classDefinitionFor, subclassDefinitionFor };
}
