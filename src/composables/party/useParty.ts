import { computed } from "vue";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import type { Json } from "@/types/database.generated";
import type { PartyMember, PartyMemberInsert, PartyMemberUpdate, SpellSlotEntry } from "@/types/party.types";
import { useToast } from "@/composables/useToast";

const QUERY_KEY = "party";

// `level` is a computed field the generated types cannot see (its argument is named `p`, not unnamed, so the select
// parser reports "column 'level' does not exist"); `overrideTypes` states the row shape the database really returns.
async function fetchParty(campaignId: string): Promise<PartyMember[]> {
  const { data, error } = await supabase
    .from("party_members")
    .select("*, level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices, rule_effects")
    .eq("campaign_id", campaignId)
    .order("sort_order", { ascending: true })
    .overrideTypes<PartyMember[], { merge: false }>();
  if (error) throw error;
  return data;
}

async function createPartyMember(member: PartyMemberInsert): Promise<PartyMember> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("party_members")
    .insert({ ...member, user_id: user!.id })
    // `level` is a computed field, so the returned row carries it only when asked.
    .select("*, level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices, rule_effects")
    .single()
    .overrideTypes<PartyMember, { merge: false }>();
  if (error) throw error;
  return data;
}

async function updatePartyMember(id: string, update: PartyMemberUpdate): Promise<PartyMember> {
  const { data, error } = await supabase
    .from("party_members")
    .update(update)
    .eq("id", id)
    .select("*, level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices, rule_effects")
    .single()
    .overrideTypes<PartyMember, { merge: false }>();
  if (error) throw error;
  return data;
}

async function deletePartyMember(member: PartyMember): Promise<void> {
  const { data, error } = await supabase
    .from("party_members")
    .delete()
    .eq("id", member.id)
    .select("id");
  if (error) throw error;
  if (!data?.length) {
    throw new Error("This character could not be removed. Detach claimed characters instead, and restore anyone in the Hall of the Fallen first.");
  }
}

/** The roster read; shared by `useParty` and the navigation prefetch. */
export function partyListQuery(campaignId: string | null) {
  return {
    queryKey: [QUERY_KEY, campaignId] as const,
    queryFn: () => {
      if (!campaignId) throw new Error("useParty fetched without a campaign — enabled guarantees it's set");
      return fetchParty(campaignId);
    },
  };
}

/** `enabled` lets permanently-mounted callers defer the fetch until their panel
 *  is open — see {@link useNpcs} for the rationale. */
export function useParty(enabled?: () => boolean) {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const options = computed(() => partyListQuery(campaignId.value));
  const run = useTestRun();
  const query = useQuery({
    queryKey: computed(() => options.value.queryKey),
    queryFn: () => options.value.queryFn(),
    enabled: () => !!campaignId.value && (enabled?.() ?? true),
  });
  // A test run writes no sheet, so under its runner the sheets read as the fight has them.
  return { ...query, data: computed(() => query.data.value && run.sheets(query.data.value)) };
}

export function useCreatePartyMember() {
  const queryClient = useQueryClient();
  return useMutation({
    // Callers choose whether this is a campaign character or a resting-pool
    // character. Deriving it from persisted active state can attach a new
    // player character to a campaign they no longer belong to.
    mutationFn: (member: PartyMemberInsert) => createPartyMember(member),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useUpdatePartyMember() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({ id, update }: { id: string; update: PartyMemberUpdate }) =>
      run.active() ? undefined : updatePartyMember(id, update),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

/**
 * One spell slot's spent count (`set_spell_slot_used`): the only way a pip is written, since the slots are derived from the
 * class rows and `party_members` has no column for them. The server sets one slot's count, so two tabs marking different
 * slots cannot overwrite each other; it answers with the character's complete slots, which go straight into the cached rows.
 */
export function useSetSpellSlotUsed() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({
      partyMemberId,
      pool,
      level,
      used,
    }: {
      partyMemberId: string;
      pool: SpellSlotEntry["pool"];
      level: number;
      used: number;
    }) => {
      if (run.active()) return;
      const { data, error } = await supabase
        .rpc("set_spell_slot_used", { p_member_id: partyMemberId, p_pool: pool, p_level: level, p_used: used })
        .overrideTypes<SpellSlotEntry[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    onSuccess: (slots, { partyMemberId }) => {
      if (slots === undefined) return;
      const put = (rows: unknown) =>
        Array.isArray(rows) ? rows.map((row: PartyMember) => (row.id === partyMemberId ? { ...row, spell_slots: slots } : row)) : rows;
      queryClient.setQueriesData({ queryKey: [QUERY_KEY] }, put);
      queryClient.setQueriesData({ queryKey: [MY_CHARS_KEY] }, put);
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] });
    },
  });
}

type ResourceAnswer = Pick<PartyMember, "resources_used" | "class_choices">;

function isResourceAnswer(value: Json | null): value is Json & ResourceAnswer {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && typeof value.resources_used === "object" && value.resources_used !== null && !Array.isArray(value.resources_used)
    && typeof value.class_choices === "object" && value.class_choices !== null && !Array.isArray(value.class_choices);
}

/**
 * What a character has spent of one feature pool (`use_resource`): the only way a use is written, since `resources_used` is not
 * writable with the row. `by` is added to what is spent (negative gives back); the server refuses a spend past `max`, adds to the
 * count under a row lock so two tabs spending at once both land, and, with `toggle`, switches that `<key>_active` choice in the
 * same call so a toggle that costs uses cannot pay without switching or switch without paying. It answers with the spent uses
 * and the class choices, which go straight into the cached rows.
 */
export function useResource() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({
      partyMemberId,
      key,
      by,
      max,
      rest,
      shortRestRegain,
      toggle,
      on,
    }: {
      partyMemberId: string;
      key: string;
      by: number;
      max: number;
      rest: "short" | "long";
      shortRestRegain?: number;
      toggle?: string;
      on?: boolean;
    }) => {
      if (run.active()) return;
      const { data, error } = await supabase
        .rpc("use_resource", {
          p_member_id: partyMemberId,
          p_key: key,
          p_by: by,
          p_max: max,
          p_rest: rest,
          p_short_rest_regain: shortRestRegain,
          p_toggle: toggle,
          p_on: on,
        });
      if (error) throw error;
      if (!isResourceAnswer(data)) throw new Error("use_resource answered with something else than the spent uses and the class choices.");
      return data;
    },
    onSuccess: (answer, { partyMemberId }) => {
      if (answer === undefined) return;
      const put = (rows: unknown) =>
        Array.isArray(rows)
          ? rows.map((row: PartyMember) =>
              row.id === partyMemberId ? { ...row, resources_used: answer.resources_used, class_choices: answer.class_choices } : row)
          : rows;
      queryClient.setQueriesData({ queryKey: [QUERY_KEY] }, put);
      queryClient.setQueriesData({ queryKey: [MY_CHARS_KEY] }, put);
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] });
    },
  });
}

/** Atomic cast mutation: slot, Metamagic, and concentration commit together. */
export function useCastCharacterSpell() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({
      partyMemberId,
      slotLevel,
      pool,
      concentrationState = null,
      metamagicName = null,
      metamagicNames,
      metamagicChoices = {},
      characterSpellId = null,
      parentCastId = null,
    }: {
      partyMemberId: string;
      slotLevel: number;
      pool: "spellcasting" | "pact" | "temporary";
      concentrationState?: PartyMember["concentration"];
      metamagicName?: string | null;
      metamagicNames?: string[];
      metamagicChoices?: Record<string, Json | undefined>;
      characterSpellId?: string | null;
      parentCastId?: string | null;
    }) => {
      if (run.active()) return;
      const { data, error } = await supabase.rpc("cast_character_spell_v4", {
        p_party_member_id: partyMemberId,
        p_slot_level: slotLevel,
        p_slot_pool: pool,
        p_concentration_state: concentrationState ?? undefined,
        p_metamagic_names: metamagicNames ?? (metamagicName ? [metamagicName] : []),
        p_character_spell_id: characterSpellId ?? undefined,
        p_metamagic_choices: metamagicChoices,
        p_parent_cast_id: parentCastId ?? undefined,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

/**
 * A spell its caster has cast, put on a character of the table (#911 wave 10): the database copies the spell's `while_active` onto the
 * target, and every roll that reads the target's rules reads it. One of a spell at a time: casting it again replaces it. A concentration
 * spell is put on only once the cast has set the caster's concentration, which the database checks.
 */
export function usePutSpellEffect() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({ casterId, spellId, targetId }: { casterId: string; spellId: string; targetId: string }) => {
      if (run.active()) return;
      const { error } = await supabase.rpc("put_spell_effect", { p_caster_id: casterId, p_spell_id: spellId, p_target_id: targetId });
      if (error) throw error;
    },
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }), queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] })]),
  });
}

/** Ends what lasts on a character: its player, the player of whoever cast it, or the DM. */
export function useEndActiveEffect() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({ memberId, effectId }: { memberId: string; effectId: string }) => {
      if (run.active()) return;
      const { error } = await supabase.rpc("end_active_effect", { p_member_id: memberId, p_effect_id: effectId });
      if (error) throw error;
    },
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }), queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] })]),
  });
}

function useSorcererRpc(name: "activate_innate_sorcery" | "end_innate_sorcery" | "restore_sorcery_points") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (partyMemberId: string) => {
      const { data, error } = await supabase.rpc(name, { p_party_member_id: partyMemberId });
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useActivateInnateSorcery() { return useSorcererRpc("activate_innate_sorcery"); }
export function useEndInnateSorcery() { return useSorcererRpc("end_innate_sorcery"); }
export function useRestoreSorceryPoints() { return useSorcererRpc("restore_sorcery_points"); }

/**
 * Atomic slot, class-resource, innate-use, hit dice and Sorcerer rest recovery. A short rest spends `hitDice` (class row id to
 * the dice rolled) and the server refuses more than a row has left; a long rest returns them by the edition's rule.
 */
export function useTakeSpellcastingRest() {
  const queryClient = useQueryClient();
  const run = useTestRun();
  return useMutation({
    mutationFn: async ({ partyMemberId, rest, hitDice = {}, onlyIfCalled = false }: { partyMemberId: string; rest: "short" | "long"; hitDice?: Record<string, number>; onlyIfCalled?: boolean }) => {
      if (run.active()) return;
      const { data, error } = await supabase.rpc("take_spellcasting_rest", {
        p_party_member_id: partyMemberId,
        p_rest: rest,
        p_hit_dice: hitDice,
        p_only_if_called: onlyIfCalled,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, { partyMemberId }) => {
      // A rest ticks a custom rule's tracker, and what the character's rules do follows it (`rule_effects`): the caller that asks
      // the character for a rest's saves waits until the party has been read again, so it asks about the character as the rest left it.
      const reread = Promise.all([queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }), queryClient.invalidateQueries({ queryKey: ["my-characters"] })]);
      // The hit dice left are on the class rows.
      queryClient.invalidateQueries({ queryKey: ["character_classes"] });
      queryClient.invalidateQueries({ queryKey: ["characterSpells", partyMemberId] });
      queryClient.invalidateQueries({ queryKey: ["characterSpellsDetails", partyMemberId] });
      return reread;
    },
  });
}


/** Atomic Flexible Casting conversion between Sorcery Points and spell slots. */
export function useConvertSorceryPoints() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      partyMemberId,
      direction,
      slotLevel,
      pool = "spellcasting",
    }: {
      partyMemberId: string;
      direction: "points_to_slot" | "slot_to_points";
      slotLevel: number;
      pool?: "spellcasting" | "pact" | "temporary";
    }) => {
      const { data, error } = await supabase.rpc("convert_sorcery_points", {
        p_party_member_id: partyMemberId,
        p_direction: direction,
        p_slot_level: slotLevel,
        p_slot_pool: pool,
      }).overrideTypes<
        { spell_slots: SpellSlotEntry[]; resources_used: PartyMember["resources_used"] },
        { merge: false }
      >();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useDeletePartyMember() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: deletePartyMember,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
    onError: (e) => toast.error(toast.fromError(e)),
  });
}

export const MY_CHARS_KEY = "my-characters";

async function fetchMyCharacters(
  campaignId: string,
  userId: string,
  linkedMemberId: string | null,
): Promise<PartyMember[]> {
  // Include: chars owned by this user (new chars) AND the currently-linked char
  // (handles pre-ownership-migration chars whose owner_user_id is still null).
  const orParts = [`owner_user_id.eq.${userId}`];
  if (linkedMemberId) orParts.push(`id.eq.${linkedMemberId}`);

  const { data, error } = await supabase
    .from("party_members")
    .select("*, level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices, rule_effects")
    .eq("campaign_id", campaignId)
    .or(orParts.join(","))
    .order("created_at", { ascending: true })
    .overrideTypes<PartyMember[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** All characters owned by the current user in the active campaign (bench + active). */
export function useMyCharacters() {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const campaignId  = computed(() => campaign.activeCampaignId);
  const userId      = computed(() => auth.user?.id);
  const linkedId    = computed(() => auth.linkedPartyMemberId);
  return useQuery({
    queryKey: computed(() => [MY_CHARS_KEY, campaignId.value, userId.value, linkedId.value] as const),
    queryFn: ({ queryKey: [, cid, uid, linked] }) => {
      if (!cid || !uid) throw new Error("useMyCharacters fetched without a campaign and user — enabled guarantees both are set");
      return fetchMyCharacters(cid, uid, linked);
    },
    enabled: () => !!campaignId.value && !!userId.value,
  });
}

/** Sets which character is active for the current user in this campaign. */
export function useSetActiveCharacter() {
  const auth = useAuthStore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (partyMemberId: string) => {
      const membershipId = auth.membership?.id;
      if (!membershipId) throw new Error("No campaign membership");
      const { error } = await supabase
        .from("campaign_members")
        .update({ party_member_id: partyMemberId })
        .eq("id", membershipId);
      if (error) throw error;
    },
    onSuccess: async () => {
      // Name the campaign: without one the reload takes the player's OLDEST
      // membership, which for someone at two tables is the wrong table, and the
      // page stops showing which character is active.
      await auth.refreshMembership(auth.membership?.campaign_id);
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] });
    },
  });
}

export function useSetDisguise() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, speciesId }: { memberId: string; speciesId: string }) => {
      const { error } = await supabase.rpc("set_disguise", {
        member_id: memberId,
        target_species: speciesId,
      });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useClearDisguise() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (memberId: string) => {
      const { error } = await supabase.rpc("clear_disguise", {
        member_id: memberId,
      });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

const OFFERED_KEY = "offered-characters";

async function fetchOfferedCharacters(campaignId: string): Promise<PartyMember[]> {
  const { data, error } = await supabase
    .from("party_members")
    .select("*, level, proficiency_bonus, origin_grants, spell_slots, unspent_levels, level_choices, rule_effects")
    .eq("campaign_id", campaignId)
    .eq("is_dm_managed", true)
    .is("owner_user_id", null)
    .order("created_at", { ascending: true })
    .overrideTypes<PartyMember[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** Characters created by the DM and offered to any player in the campaign. */
export function useOfferedCharacters() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [OFFERED_KEY, campaignId.value] as const),
    queryFn: ({ queryKey: [, cid] }) => {
      if (!cid) throw new Error("useOfferedCharacters fetched without a campaign — enabled guarantees it's set");
      return fetchOfferedCharacters(cid);
    },
    enabled: () => !!campaignId.value,
  });
}

/** Assumes a DM-offered character: deep-copies it into the caller's ownership and sets it active. */
export function useAssumeCharacter() {
  const queryClient = useQueryClient();
  const auth = useAuthStore();
  return useMutation({
    mutationFn: async (originalId: string): Promise<string> => {
      const { data, error } = await supabase.rpc("assume_character", {
        p_original_id: originalId,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: async () => {
      await auth.refreshMembership(auth.membership?.campaign_id);
      void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: [OFFERED_KEY] });
      void queryClient.invalidateQueries({ queryKey: [MY_CHARS_KEY] });
    },
  });
}
