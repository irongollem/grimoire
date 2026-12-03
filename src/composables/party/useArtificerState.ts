import { ref, computed, watch, type Ref } from "vue";
import { useOptionSetRows } from "@/composables/rules/useFeatures";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import type { PartyMember } from "@/types/party.types";

/** One infusion: its own `class_features` row (`mechanics.option_of`), with the row's description (TipTap JSON), if any. */
export interface ArtificerInfusionView {
  id: string;
  name: string;
  min_level: number;
  description: string | null;
}

/** The stored picks: `class_choices.infusions_known` is a list of class_features row ids. */
function knownIds(member: PartyMember): string[] {
  const raw = member.class_choices?.infusions_known;
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
}

/**
 * `artificerLevel` is the level of the class that holds the `infusion_slots` pool (`poolLevel`), 0 when the character
 * holds none: holding the pool is what makes someone an infuser, whatever the class is called.
 */
export function useArtificerState(
  member: Ref<PartyMember>,
  artificerLevel: Ref<number>,
) {
  const { mutate: updateMember } = useUpdatePartyMember();
  const { data: partyInventory } = usePartyInventory();
  const { data: infusionRows } = useOptionSetRows("artificer_infusion");

  const memberInventoryItems = computed(() =>
    (partyInventory.value ?? []).filter(i => i.carried_by === member.value.id),
  );

  const allInfusions = computed<ArtificerInfusionView[]>(() =>
    infusionRows.value === undefined
      ? []
      : infusionRows.value.map(r => ({
          id: r.feature.id,
          name: r.feature.name,
          min_level: r.min_level,
          description: r.feature.description,
        })),
  );

  const knownInfusions = computed<ArtificerInfusionView[]>(() => {
    const known = new Set(knownIds(member.value));
    return allInfusions.value.filter(i => known.has(i.id));
  });

  const localActiveInfusions = ref<{ feature_id: string; inv_item_id: string | null }[]>([]);

  watch(
    () => [member.value.id, member.value.updated_at],
    () => { localActiveInfusions.value = [...(member.value.active_infusions ?? [])]; },
    { immediate: true },
  );

  function persistActiveInfusions() {
    updateMember({ id: member.value.id, update: { active_infusions: localActiveInfusions.value } });
  }

  // Infusions known scale with Artificer level: 4 at L2, 6 at L6, 8 at L10,
  // 10 at L14, 12 at L18 (TCoE). Without this cap all infusions were learnable.
  const infusionKnownCap = computed(() => {
    const lvl = artificerLevel.value;
    if (lvl >= 18) return 12;
    if (lvl >= 14) return 10;
    if (lvl >= 10) return 8;
    if (lvl >= 6) return 6;
    if (lvl >= 2) return 4;
    return 0;
  });

  const availableInfusionsToLearn = computed(() => {
    if (knownInfusions.value.length >= infusionKnownCap.value) return [];
    const known = new Set(knownIds(member.value));
    return allInfusions.value.filter(inf => inf.min_level <= artificerLevel.value && !known.has(inf.id));
  });

  function learnInfusion(featureId: string) {
    const existing = knownIds(member.value);
    if (existing.includes(featureId) || existing.length >= infusionKnownCap.value) return;
    const newChoices = { ...member.value.class_choices, infusions_known: [...existing, featureId] };
    updateMember({ id: member.value.id, update: { class_choices: newChoices } });
  }

  function applyInfusion(featureId: string, invItemId: string | null) {
    localActiveInfusions.value = [...localActiveInfusions.value, { feature_id: featureId, inv_item_id: invItemId }];
    persistActiveInfusions();
  }

  function removeActiveInfusion(featureId: string) {
    localActiveInfusions.value = localActiveInfusions.value.filter(a => a.feature_id !== featureId);
    persistActiveInfusions();
  }

  return {
    memberInventoryItems,
    knownInfusions,
    localActiveInfusions,
    availableInfusionsToLearn,
    learnInfusion,
    applyInfusion,
    removeActiveInfusion,
  };
}
