import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import type { LibraryRule, Rule, RuleInsert, RuleUpdate } from "@/types/rule.types";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { RulesetKey } from "@/types/ruleset.types";

// ── SRD Rules ─────────────────────────────────────────────────────────────────

const LIBRARY_KEY = "library_rules";

async function fetchLibraryRules(ruleset: RulesetKey): Promise<LibraryRule[]> {
  const { data, error } = await supabase
    .from("library_rules")
    .select("*")
    .eq("ruleset", ruleset)
    .order("name", { ascending: true });
  if (error) throw error;
  return data as LibraryRule[];
}

const COMPENDIUM_LIMIT = 5;

/** The Compendium's rules of one edition whose name holds what was typed, taken literally (`%` and `_` are not wildcards). */
export async function searchLibraryRules(ruleset: RulesetKey, q: string): Promise<LibraryRule[]> {
  const literal = q.replace(/[\\%_]/g, "\\$&");
  const { data, error } = await supabase
    .from("library_rules")
    .select("*")
    .eq("ruleset", ruleset)
    .ilike("name", `%${literal}%`)
    .order("name", { ascending: true })
    .limit(COMPENDIUM_LIMIT);
  if (error) throw error;
  return data as LibraryRule[];
}

export function useLibraryRuleSearch(term: MaybeRefOrGetter<string>) {
  const { ruleset } = useTableRuleset();
  return useQuery({
    queryKey: computed(() => [LIBRARY_KEY, "search", ruleset.value, toValue(term)] as const),
    queryFn: ({ queryKey: [, , rs, q] }) => searchLibraryRules(rs, q),
    enabled: () => toValue(term).length >= 2,
    staleTime: Infinity,
  });
}

export function useLibraryRules() {
  const { ruleset } = useTableRuleset();
  return useQuery({
    queryKey: computed(() => [LIBRARY_KEY, ruleset.value] as const),
    queryFn: ({ queryKey: [, rs] }) => fetchLibraryRules(rs),
    staleTime: Infinity,
  });
}

// ── Custom Rules ──────────────────────────────────────────────────────────────

const CUSTOM_KEY = "rules";

async function fetchRules(campaignId: string, ruleset: RulesetKey): Promise<Rule[]> {
  const { data, error } = await supabase
    .from("rules")
    .select("*")
    .eq("campaign_id", campaignId)
    .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
    .order("title", { ascending: true });
  if (error) throw error;
  return data as Rule[];
}

async function fetchRule(id: string): Promise<Rule> {
  const { data, error } = await supabase.from("rules").select("*").eq("id", id).single();
  if (error) throw error;
  return data as Rule;
}

async function createRule(rule: RuleInsert & { campaign_id: string }): Promise<Rule> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("rules")
    .insert({ ...rule, user_id: user!.id })
    .select()
    .single();
  if (error) throw error;
  return data as Rule;
}

async function updateRule(id: string, update: RuleUpdate): Promise<Rule> {
  const { data, error } = await supabase
    .from("rules")
    .update(update)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as Rule;
}

async function deleteRule(id: string): Promise<void> {
  const { error } = await supabase.from("rules").delete().eq("id", id);
  if (error) throw error;
}

export function useRules(enabled: () => boolean = () => true) {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const { ruleset } = useTableRuleset();
  return useQuery({
    queryKey: computed(() => [CUSTOM_KEY, campaignId.value, ruleset.value] as const),
    queryFn: ({ queryKey: [, cid, rs] }) => {
      if (cid === null) throw new Error("useRules fetched without a campaign");
      return fetchRules(cid, rs);
    },
    enabled: () => !!campaignId.value && enabled(),
    staleTime: Infinity,
  });
}

/**
 * Player-facing: the active campaign's player-visible rules.
 *
 * Scoped to the campaign in the query, not left to RLS: the policy lets a
 * player read the visible rules of every campaign they play in, so without the
 * filter a player in two campaigns saw the other campaign's house rules on
 * this one's character sheet and rules tab.
 */
export function usePlayerVisibleRules() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const { ruleset } = useTableRuleset();
  return useQuery({
    queryKey: computed(() => [CUSTOM_KEY, "player-visible", campaignId.value, ruleset.value] as const),
    queryFn: async ({ queryKey: [, , cid, rs] }): Promise<Rule[]> => {
      if (cid === null) throw new Error("usePlayerVisibleRules fetched without a campaign");
      const { data, error } = await supabase
        .from("rules")
        .select("*")
        .eq("campaign_id", cid)
        .eq("is_player_visible", true)
        .or(`ruleset.is.null,ruleset.eq.${rs}`)
        .order("title", { ascending: true });
      if (error) throw error;
      return data as Rule[];
    },
    enabled: () => !!campaignId.value,
    staleTime: 1000 * 60 * 5,
  });
}

export function useRule(id: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [CUSTOM_KEY, toValue(id)] as const),
    queryFn: ({ queryKey: [, ruleId] }) => fetchRule(ruleId),
    enabled: () => !!toValue(id),
  });
}

export function useCreateRule() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: (rule: RuleInsert) =>
      createRule({ ...rule, campaign_id: campaign.activeCampaignId! }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [CUSTOM_KEY, campaign.activeCampaignId] }),
  });
}

export function useUpdateRule() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: RuleUpdate }) => updateRule(id, update),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: [CUSTOM_KEY, campaign.activeCampaignId] });
      queryClient.invalidateQueries({ queryKey: [CUSTOM_KEY, id] });
    },
  });
}

export function useDeleteRule() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: deleteRule,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [CUSTOM_KEY, campaign.activeCampaignId] }),
  });
}
