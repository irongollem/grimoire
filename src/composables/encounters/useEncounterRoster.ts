/**
 * Who is in an encounter's draft (#1437): the creatures and heroes to show and pick from, and the difficulty they add
 * up to. Shared by the builder and the fight setup dialog, which hand it to `EncounterCombatants`.
 */
import { computed, watch } from "vue";
import { useUpdateCampaign } from "@/composables/campaign/useCampaigns";
import { useTrapResolver } from "@/composables/dungeon-features/useTraps";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useEncounterDifficulty } from "@/composables/encounters/useEncounterDifficulty";
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import { encounterMonsterIds } from "@/lib/encounters/monsterIds";
import { useCampaignStore } from "@/stores/campaign";
import type { CombatantDef, FactionDef } from "@/types/encounter.types";

interface RosterDraft {
  combatants: CombatantDef[];
  factions: FactionDef[];
  party_member_ids: string[];
  companion_ids: string[];
  party_member_factions: Record<string, string>;
  trapRefs: string[];
}

type RosterFill = (field: "party_member_ids" | "companion_ids", ids: string[]) => void;

/**
 * `fillParty`: a draft nobody has set up yet starts with the whole party and its companions; the DM benches from there.
 * `fill`: how that default is written, for an editor that must tell it apart from an edit.
 */
export function useEncounterRoster(
  form: RosterDraft,
  { fillParty, fill = (field, ids) => { form[field] = ids; } }: { fillParty: boolean; fill?: RosterFill },
) {
  const campaign = useCampaignStore();
  // Two reads per entity, deliberately not one: `monsters`/`allTraps` resolve
  // combatants and trap refs the encounter already stores, which must survive
  // even after the DM rescopes them to another campaign (#597) — so those are
  // read by id with no scope filter. `pickableMonsters` backs the "add new"
  // search, which only offers this campaign's own creatures, and is the slim index.
  const { data: pickableMonsters } = useMonsterIndex();
  const { data: party, isLoading: partyLoading } = useActiveParty();
  const { data: companions } = useCompanions();
  // A pet is never offered for an encounter: it ignores combat (#1115).
  // Undefined until the companions have loaded, so the auto-select below waits for them.
  const fieldableCompanions = computed(() => companions.value?.filter(takesPartInCombat));
  const { data: npcs } = useNpcs();
  const { mutateAsync: updateCampaign } = useUpdateCampaign();

  const excludedMonsterIds = computed(
    () => new Set(campaign.activeCampaign?.excluded_monster_ids ?? []),
  );

  async function toggleHideMonster(monsterId: string) {
    const cid = campaign.activeCampaignId;
    if (!cid || !campaign.activeCampaign) return;
    const current = campaign.activeCampaign.excluded_monster_ids ?? [];
    const next = current.includes(monsterId)
      ? current.filter((id) => id !== monsterId)
      : [...current, monsterId];
    await updateCampaign({ id: cid, update: { excluded_monster_ids: next } });
    campaign.activeCampaign = {
      ...campaign.activeCampaign,
      excluded_monster_ids: next,
    };
  }

  // The monsters this encounter stores (combatants, and companions' source
  // monsters for difficulty), read by id. Art is merged for the battlefield tokens.
  const { data: monsterMap } = useMonstersByIds(
    () =>
      encounterMonsterIds(
        form.combatants,
        (companions.value ?? []).filter((c) => form.companion_ids.includes(c.id)),
      ),
    { withArt: true },
  );
  const monsters = computed(() => [...monsterMap.value.values()]);

  if (fillParty) {
    // Fills only from a resolved roster (party AND memorials loaded): an unresolved
    // one is undefined, so the fallen can never be seeded in the loading window.
    let partyFilled = false;
    watch(
      party,
      (members) => {
        if (!members || partyFilled) return;
        partyFilled = true;
        if (members.length && !form.party_member_ids.length) {
          fill("party_member_ids", members.map((m) => m.id));
        }
      },
      { immediate: true },
    );

    // Companions fill once too, from loaded data: `once` would spend itself on
    // the immediate call while the companions were still loading.
    let companionsFilled = false;
    watch(
      fieldableCompanions,
      (comps) => {
        if (!comps || companionsFilled) return;
        companionsFilled = true;
        if (comps.length && !form.companion_ids.length) {
          fill("companion_ids", comps.map((c) => c.id));
        }
      },
      { immediate: true },
    );
  }

  function togglePartyMember(memberId: string) {
    const idx = form.party_member_ids.indexOf(memberId);
    if (idx >= 0) form.party_member_ids.splice(idx, 1);
    else form.party_member_ids.push(memberId);
  }

  function setMemberFaction(memberId: string, factionId: string) {
    form.party_member_factions[memberId] = factionId;
  }

  function toggleCompanion(companionId: string) {
    const idx = form.companion_ids.indexOf(companionId);
    if (idx >= 0) form.companion_ids.splice(idx, 1);
    else form.companion_ids.push(companionId);
  }

  // Resolves the traps the form holds (a stored one or one just picked), library and
  // own alike; only those library rows are read.
  const { byId: trapsById } = useTrapResolver(
    () => ({ includeAllScopes: true }),
    () => form.trapRefs,
  );
  const allTraps = computed(() => [...trapsById.value.values()]);

  const { difficulty, thresholdTiers, enemyEntries } = useEncounterDifficulty({
    combatants: computed(() => form.combatants),
    factions: computed(() => form.factions),
    partyMemberIds: computed(() => form.party_member_ids),
    companionIds: computed(() => form.companion_ids),
    trapIds: computed(() => form.trapRefs),
    monsters,
    npcs: computed(() => npcs.value ?? []),
    party,
    companions,
    allTraps,
  });

  return {
    party,
    partyLoading,
    /** False until the heroes a fight would field are known. */
    rosterReady: computed(() => party.value != null && companions.value != null),
    fieldableCompanions,
    npcs,
    pickableMonsters,
    monsters,
    excludedMonsterIds,
    toggleHideMonster,
    togglePartyMember,
    toggleCompanion,
    setMemberFaction,
    allTraps,
    difficulty,
    thresholdTiers,
    enemyEntries,
  };
}
