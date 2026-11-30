import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useAllCampaignCharacterClasses, useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useParty } from "@/composables/party/useParty";
import { useAllCustomClasses, useAllSystemClasses } from "@/composables/rules/useCustomClasses";
import { useAllCustomSubclasses } from "@/composables/rules/useCustomSubclasses";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { levelsSpent as levelsSpentOn } from "@/lib/party/classLabel";
import { featureIdsNeeded, grantedFeatures, type GrantedFeature } from "@/rules/features/characterFeatures";
import { backgroundInputOf, classInputsFor, speciesInputOf, type ClassDefinitionSet } from "@/rules/features/classEngine";
import { useBackgroundsByIds } from "@/composables/rules/useBackgrounds";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import type { CharacterClass } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";

/**
 * The features a character's classes grant, for the places that need only what they do (Jack of All Trades, Wild
 * Shape), not the whole sheet's pools and actions (`useCharacterFeatures`). `undefined` until every row, definition
 * and feature has loaded: a roll or a tab must not be judged on a half-loaded answer.
 */
export type MemberChoices = Pick<PartyMember, "id" | "class_choices" | "level_choices" | "species_id" | "subrace" | "background_id">;

function useClassDefinitions() {
  const system = useAllSystemClasses();
  const custom = useAllCustomClasses();
  const subclasses = useAllCustomSubclasses();
  const definitions = computed<ClassDefinitionSet>(() => ({
    system: system.data.value ?? [],
    custom: custom.data.value ?? [],
    subclasses: subclasses.data.value ?? [],
  }));
  const loaded = computed(() => system.data.value !== undefined && custom.data.value !== undefined && subclasses.data.value !== undefined);
  async function settled() {
    for (const q of [system, custom, subclasses]) if (q.data.value === undefined) await q.suspense();
  }
  return { definitions, loaded, settled };
}

/** One character's granted features and the class rows they came from. */
export function useMemberGrants(member: MaybeRefOrGetter<MemberChoices | null | undefined>) {
  const memberId = computed(() => toValue(member)?.id);
  const classesQuery = useCharacterClasses(memberId);
  const defs = useClassDefinitions();
  const classRows = computed<CharacterClass[] | undefined>(() => classesQuery.data.value);

  const inputs = computed(() => classInputsFor(classRows.value ?? [], defs.definitions.value));
  const { data: speciesById, isLoading: speciesLoading, settled: speciesSettled } = useSpeciesByIds(() => [toValue(member)?.species_id]);
  const speciesInput = computed(() => {
    const m = toValue(member);
    return speciesInputOf(m?.species_id ? speciesById.value.get(m.species_id) : null, m?.subrace);
  });
  const { data: backgroundById, isLoading: backgroundLoading, settled: backgroundSettled } = useBackgroundsByIds(() => [toValue(member)?.background_id]);
  const backgroundInput = computed(() => {
    const id = toValue(member)?.background_id;
    return backgroundInputOf(id ? backgroundById.value.get(id) : null);
  });
  const featureIds = computed(() => featureIdsNeeded(inputs.value, toValue(member)?.class_choices ?? {}, speciesInput.value, backgroundInput.value));
  const featuresQuery = useFeaturesByIds(featureIds);

  const granted = computed<GrantedFeature[] | undefined>(() => {
    const m = toValue(member);
    const rows = classRows.value;
    if (!m || rows === undefined || !defs.loaded.value || speciesLoading.value || backgroundLoading.value) return undefined;
    if (featureIds.value.length > 0 && featuresQuery.data.value === undefined) return undefined;
    return grantedFeatures({
      classes: inputs.value,
      species: speciesInput.value,
      background: backgroundInput.value,
      featuresById: new Map((featuresQuery.data.value ?? []).map((f) => [f.id, f])),
      classChoices: m.class_choices,
      levelChoices: m.level_choices,
      characterLevel: levelsSpentOn(rows),
    });
  });

  /** Resolves once `granted` has a value. */
  async function settled(): Promise<void> {
    if (!toValue(member)) return;
    if (classesQuery.data.value === undefined) await classesQuery.suspense();
    await defs.settled();
    await speciesSettled();
    await backgroundSettled();
    if (featureIds.value.length > 0 && featuresQuery.data.value === undefined) await featuresQuery.suspense();
  }

  return { classRows, granted, settled };
}

/** Every party member's granted features in the active campaign, for a roster that reads them in one pass. */
export function useCampaignGrants() {
  const classesQuery = useAllCampaignCharacterClasses();
  const partyQuery = useParty();
  const defs = useClassDefinitions();

  const rowsByMember = computed(() => {
    const rows = classesQuery.data.value;
    if (rows === undefined) return null;
    const byMember = new Map<string, CharacterClass[]>();
    for (const row of rows) {
      const list = byMember.get(row.party_member_id);
      if (list) list.push(row);
      else byMember.set(row.party_member_id, [row]);
    }
    return byMember;
  });

  const { data: speciesById, isLoading: speciesLoading, settled: speciesSettled } = useSpeciesByIds(() =>
    (partyQuery.data.value ?? []).map((m) => m.species_id),
  );
  const speciesInputFor = (m: MemberChoices) =>
    speciesInputOf(m.species_id ? speciesById.value.get(m.species_id) : null, m.subrace);
  const { data: backgroundById, isLoading: backgroundLoading, settled: backgroundSettled } = useBackgroundsByIds(() =>
    (partyQuery.data.value ?? []).map((m) => m.background_id),
  );
  const backgroundInputFor = (m: MemberChoices) =>
    backgroundInputOf(m.background_id ? backgroundById.value.get(m.background_id) : null);

  const featureIds = computed(() => {
    const byMember = rowsByMember.value;
    const ids = new Set<string>();
    if (byMember === null) return [];
    for (const m of partyQuery.data.value ?? []) {
      const inputs = classInputsFor(byMember.get(m.id) ?? [], defs.definitions.value);
      for (const id of featureIdsNeeded(inputs, m.class_choices, speciesInputFor(m), backgroundInputFor(m))) ids.add(id);
    }
    return [...ids];
  });
  const featuresQuery = useFeaturesByIds(featureIds);

  const ready = computed(
    () =>
      rowsByMember.value !== null &&
      partyQuery.data.value !== undefined &&
      defs.loaded.value &&
      !speciesLoading.value &&
      !backgroundLoading.value &&
      (featureIds.value.length === 0 || featuresQuery.data.value !== undefined),
  );

  /** The member's granted features; none until `ready`, and none for a character with no class rows. */
  function grantedFor(member: MemberChoices): GrantedFeature[] {
    const byMember = rowsByMember.value;
    if (!ready.value || byMember === null) return [];
    const rows = byMember.get(member.id) ?? [];
    return grantedFeatures({
      classes: classInputsFor(rows, defs.definitions.value),
      species: speciesInputFor(member),
      background: backgroundInputFor(member),
      featuresById: new Map((featuresQuery.data.value ?? []).map((f) => [f.id, f])),
      classChoices: member.class_choices,
      levelChoices: member.level_choices,
      characterLevel: levelsSpentOn(rows),
    });
  }

  async function settled(): Promise<void> {
    if (classesQuery.data.value === undefined) await classesQuery.suspense();
    if (partyQuery.data.value === undefined) await partyQuery.suspense();
    await defs.settled();
    await speciesSettled();
    await backgroundSettled();
    if (featureIds.value.length > 0 && featuresQuery.data.value === undefined) await featuresQuery.suspense();
  }

  return { grantedFor, ready, settled };
}
