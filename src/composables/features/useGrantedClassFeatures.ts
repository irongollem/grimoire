import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useAllCampaignCharacterClasses, useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useParty } from "@/composables/party/useParty";
import { useFeaturesByIds } from "@/composables/rules/useFeatures";
import { levelsSpent as levelsSpentOn } from "@/lib/party/classLabel";
import { featureIdsNeeded, grantedFeatures, type GrantedFeature } from "@/rules/features/characterFeatures";
import { classInputsFromRows } from "@/rules/features/classEngine";
import type { CharacterClass } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";

/**
 * The features a character's classes grant, for the places that need only what they do (Jack of All Trades, Wild
 * Shape), not the whole sheet's pools and actions (`useCharacterFeatures`). `undefined` until every row and feature
 * has loaded: a roll or a tab must not be judged on a half-loaded answer. The rows carry their definitions' feature
 * maps (computed fields), so no class or subclass definition is read here.
 */
export type MemberChoices = Pick<PartyMember, "id" | "class_choices" | "level_choices">;

/** One character's granted features and the class rows they came from. */
export function useMemberGrants(member: MaybeRefOrGetter<MemberChoices | null | undefined>) {
  const memberId = computed(() => toValue(member)?.id);
  const classesQuery = useCharacterClasses(memberId);
  const classRows = computed<CharacterClass[] | undefined>(() => classesQuery.data.value);

  const inputs = computed(() => classInputsFromRows(classRows.value ?? []));
  const featureIds = computed(() => featureIdsNeeded(inputs.value, toValue(member)?.class_choices ?? {}));
  const featuresQuery = useFeaturesByIds(featureIds);

  const granted = computed<GrantedFeature[] | undefined>(() => {
    const m = toValue(member);
    const rows = classRows.value;
    if (!m || rows === undefined) return undefined;
    if (featureIds.value.length > 0 && featuresQuery.data.value === undefined) return undefined;
    return grantedFeatures({
      classes: inputs.value,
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
    if (featureIds.value.length > 0 && featuresQuery.data.value === undefined) await featuresQuery.suspense();
  }

  return { classRows, granted, settled };
}

/** Every party member's granted features in the active campaign, for a roster that reads them in one pass. */
export function useCampaignGrants() {
  const classesQuery = useAllCampaignCharacterClasses();
  const partyQuery = useParty();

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

  const featureIds = computed(() => {
    const byMember = rowsByMember.value;
    const ids = new Set<string>();
    if (byMember === null) return [];
    for (const m of partyQuery.data.value ?? []) {
      const inputs = classInputsFromRows(byMember.get(m.id) ?? []);
      for (const id of featureIdsNeeded(inputs, m.class_choices)) ids.add(id);
    }
    return [...ids];
  });
  const featuresQuery = useFeaturesByIds(featureIds);
  const featuresById = computed(() => new Map((featuresQuery.data.value ?? []).map((f) => [f.id, f])));

  const ready = computed(
    () =>
      rowsByMember.value !== null &&
      partyQuery.data.value !== undefined &&
      (featureIds.value.length === 0 || featuresQuery.data.value !== undefined),
  );

  /** The member's granted features; none until `ready`, and none for a character with no class rows. */
  function grantedFor(member: MemberChoices): GrantedFeature[] {
    const byMember = rowsByMember.value;
    if (!ready.value || byMember === null) return [];
    const rows = byMember.get(member.id) ?? [];
    return grantedFeatures({
      classes: classInputsFromRows(rows),
      featuresById: featuresById.value,
      classChoices: member.class_choices,
      levelChoices: member.level_choices,
      characterLevel: levelsSpentOn(rows),
    });
  }

  async function settled(): Promise<void> {
    if (classesQuery.data.value === undefined) await classesQuery.suspense();
    if (partyQuery.data.value === undefined) await partyQuery.suspense();
    if (featureIds.value.length > 0 && featuresQuery.data.value === undefined) await featuresQuery.suspense();
  }

  return { grantedFor, ready, settled };
}
