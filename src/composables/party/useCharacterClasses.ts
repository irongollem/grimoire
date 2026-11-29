import { computed, toValue, type MaybeRefOrGetter, type Ref } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { normaliseIds, useRowsByIds } from "@/composables/useRowsByIds";
import { supabase } from "@/lib/supabase";
import { classLabel, classLevel } from "@/lib/party/classLabel";
import { useCampaignStore } from "@/stores/campaign";
import type {
  CharacterClass,
  CharacterClassInsert,
  CharacterClassUpdate,
  MulticlassPrereq,
} from "@/types/multiclass.types";

const QUERY_KEY = "character_classes";
const PREREQS_KEY = "multiclass_prerequisites";

async function fetchClassesForMember(partyMemberId: string): Promise<CharacterClass[]> {
  const { data, error } = await supabase
    .from("character_classes")
    .select("*")
    .eq("party_member_id", partyMemberId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CharacterClass[];
}

async function fetchAllClassesForCampaign(campaignId: string): Promise<CharacterClass[]> {
  // Join through party_members to scope by campaign. RLS already restricts to
  // the caller's own members — campaign filter is belt-and-braces.
  //
  // The `!character_classes_party_member_id_fkey` hint is mandatory, not
  // decoration (#728). A bare `party_members!inner` is ambiguous: besides the
  // direct FK, three tables hold foreign keys to *both* character_classes and
  // party_members — character_spells, ruleset_reviews and spell_change_windows
  // — so PostgREST infers a many-to-many path through each, finds four
  // candidates, and answers `300 PGRST201` instead of data.
  //
  // It failed silently for as long as it was wrong, which is why it took a log
  // trawl to find: this query throws, so every consumer sees `undefined` and
  // falls back — `memberLevelDisplay` in useEncounterDifficulty quietly reverts
  // to `party_members.level`, which is the wrong number for anyone
  // multiclassed, and the "Fighter 5 / Wizard 3" labels simply never appear.
  const { data, error } = await supabase
    .from("character_classes")
    .select("*, party_members!character_classes_party_member_id_fkey!inner(campaign_id)")
    .eq("party_members.campaign_id", campaignId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CharacterClass[];
}

async function fetchPrereqs(): Promise<MulticlassPrereq[]> {
  const { data, error } = await supabase.from("multiclass_prerequisites").select("*");
  if (error) throw error;
  return (data ?? []) as MulticlassPrereq[];
}

/**
 * Reactive list of class entries for one party member. A character with no
 * rows is classless, which is a valid state: there is nothing to fall back to,
 * and `party_members.class` is only a mirror of the primary row, never a source
 * of class data.
 */
export function useCharacterClasses(partyMemberId: Ref<string | null | undefined>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, partyMemberId.value] as const),
    queryFn: ({ queryKey: [, pmId] }) => {
      if (!pmId) throw new Error("useCharacterClasses fetched without a party member — enabled guarantees it's set");
      return fetchClassesForMember(pmId);
    },
    enabled: () => !!partyMemberId.value,
  });
}

/**
 * All class entries for the active campaign's party members. Used by views
 * that render a roster (dashboard, party tracker) so each card can show the
 * "Fighter 5 / Wizard 3" label without per-row fetches.
 */
export function useAllCampaignCharacterClasses() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, "by-campaign", campaignId.value] as const),
    queryFn: ({ queryKey: [, , cid] }) => {
      if (!cid) throw new Error("useAllCampaignCharacterClasses fetched without a campaign — enabled guarantees it's set");
      return fetchAllClassesForCampaign(cid);
    },
    enabled: () => !!campaignId.value,
  });
}

const BY_MEMBERS_KEY = [QUERY_KEY, "by-members"] as const;
const CHUNK = 100;

async function fetchClassesForMembers(memberIds: readonly string[]): Promise<Map<string, CharacterClass[]>> {
  const byMember = new Map<string, CharacterClass[]>();
  for (let i = 0; i < memberIds.length; i += CHUNK) {
    const { data, error } = await supabase
      .from("character_classes")
      .select("*")
      .in("party_member_id", memberIds.slice(i, i + CHUNK))
      .order("sort_order", { ascending: true });
    if (error) throw error;
    for (const row of (data ?? []) as CharacterClass[]) {
      const list = byMember.get(row.party_member_id) ?? [];
      list.push(row);
      byMember.set(row.party_member_id, list);
    }
  }
  return byMember;
}

/**
 * The class rows of exactly these characters, grouped by `party_member_id`
 * (a character with no rows is absent). Any set of characters, whichever
 * campaign they sit in: RLS makes a row readable exactly when its character is,
 * so no campaign is needed. The key stays under `character_classes`, so the
 * campaign doorbell keeps it live.
 */
export function useClassRowsByMember(memberIds: MaybeRefOrGetter<readonly (string | null | undefined)[]>) {
  const ids = computed(() => normaliseIds(toValue(memberIds)));
  return useRowsByIds<CharacterClass[]>({
    keyRoot: BY_MEMBERS_KEY,
    idLists: () => [ids.value],
    fetch: ([wanted]) => fetchClassesForMembers(wanted ?? []),
  });
}

/**
 * What a roster row prints for a character's class and level, from its class
 * rows alone. `labelOf` is "" while loading and for a classless character:
 * `party_members.class` is a mirror being dropped and is never consulted.
 */
export function useMemberClassLabels(members: MaybeRefOrGetter<readonly { id: string; level: number }[]>) {
  const { data: rowsByMember } = useClassRowsByMember(() => toValue(members).map((m) => m.id));
  return {
    labelOf: (memberId: string, opts?: { subclass?: boolean }): string =>
      classLabel(rowsByMember.value.get(memberId), opts),
    levelOf: (member: { id: string; level: number }): number =>
      classLevel(rowsByMember.value.get(member.id), member.level),
  };
}

/** Static PHB prereq table. Cached indefinitely — migrations change it. */
export function useMulticlassPrereqs() {
  return useQuery({
    queryKey: [PREREQS_KEY],
    queryFn: fetchPrereqs,
    staleTime: Infinity,
  });
}

export function useAddCharacterClass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (row: CharacterClassInsert) => {
      const { data, error } = await supabase
        .from("character_classes")
        .insert(row)
        .select()
        .single();
      if (error) throw error;
      return data as CharacterClass;
    },
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY, row.party_member_id] });
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "by-campaign"] });
      void queryClient.invalidateQueries({ queryKey: BY_MEMBERS_KEY });
    },
  });
}

export function useUpdateCharacterClass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, update }: { id: string; update: CharacterClassUpdate }) => {
      const { data, error } = await supabase
        .from("character_classes")
        .update(update)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data as CharacterClass;
    },
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY, row.party_member_id] });
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "by-campaign"] });
      void queryClient.invalidateQueries({ queryKey: BY_MEMBERS_KEY });
    },
  });
}
