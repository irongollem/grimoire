import { computed, type Ref } from "vue";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { levelsSpent } from "@/lib/party/classLabel";
import type { CharacterClass } from "@/types/multiclass.types";
import type { LevelChoiceEntry, PartyMember } from "@/types/party.types";

/**
 * What the de-level panel shows about the level it takes back: the entry of the last level spent, the class row it was taken
 * in, and the features its feats gave (to name them). The database undoes the level from that entry (`apply_de_level`), so
 * nothing here works out the character's lower state.
 */
export function useDeLevel(member: () => PartyMember, characterClasses: Ref<CharacterClass[]>) {
  const recorded = computed<LevelChoiceEntry | null>(() => {
    const m = member();
    // A character made at a higher level has no entry for the levels it started with.
    // Keyed by the spent ordinal: the last level spent on a class.
    const spent = levelsSpent(characterClasses.value);
    return Object.hasOwn(m.level_choices, spent) ? m.level_choices[spent] : null;
  });

  // The row is found by the definition the level was taken in, never by name.
  const classRow = computed<CharacterClass | null>(() => {
    const e = recorded.value;
    if (e === null) return null;
    return characterClasses.value.find((c) => c.class_definition_id === e.class_definition_id) ?? null;
  });

  // An entry whose class row is gone has nothing to take a level from.
  const entry = computed(() => (classRow.value === null ? null : recorded.value));

  const featIds = computed(() => (entry.value?.record ? entry.value.record.feats : []));
  const { data: features } = useFeaturesByIds(featIds);

  return {
    entry,
    classRow,
    featuresById: computed(() => new Map((features.value ?? []).map((f) => [f.id, f]))),
  };
}
