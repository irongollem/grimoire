import { computed, type Ref } from "vue";
import { useCanAskInWords, useCanOpenFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useLookupCommands } from "@/composables/search/useLookupCommands";
import { failedGroupsMessage, useGlobalSearch, type SearchGroup } from "@/composables/useGlobalSearch";
import { matchConditions } from "@/lib/search/lookupSubject";
import type { LookupSource } from "@/lib/search/lookupSource";
import type { SearchKind } from "@/lib/search/searchRoute";
import { useCampaignStore } from "@/stores/campaign";
import { useLookupUiStore } from "@/stores/ui/lookup";

/** The kinds that are rules rather than this campaign's own records. */
const RULE_KINDS: ReadonlySet<string> = new Set<SearchKind>(["spell", "monster", "item"]);

/** The DM's Look up (#1437): rules, the campaign's records, pages, actions and the Familiar. */
export function useDmLookupSource(query: Ref<string>): LookupSource {
  const lookup = useLookupUiStore();
  // Asking is in words, so it is offered only where Generative AI is on (#1449); the box says what it can do.
  const canAsk = useCanAskInWords();
  const campaign = useCampaignStore();
  const { ruleset } = useTableRuleset();
  const { data, isFetching, isError, isSemanticPending, showProUpsell, dismissProUpsell, thumbnails } = useGlobalSearch(query);
  const { pages, actions } = useLookupCommands(query);

  const groups = computed<SearchGroup[]>(() =>
    query.value.trim().length >= 2 && !isFetching.value && !isError.value ? (data.value?.groups ?? []) : [],
  );
  const failedGroups = computed(() => data.value?.failedGroups ?? []);

  return {
    // Getters, so the box follows the campaign's AI level while the surface is open.
    get placeholder() {
      return canAsk.value ? "Search or ask…" : "Search…";
    },
    get boxLabel() {
      return canAsk.value ? "Find a page, record or rule, or ask" : "Find a page, record or rule";
    },
    get boxNote() {
      return campaign.activeCampaignId !== null && campaign.aiLevel === "none" ? "Smart search is off: matching words only" : null;
    },
    kindLabels: true,
    groupsHeading: "In this campaign",
    conditions: computed(() =>
      matchConditions(query.value, ruleset.value).flatMap((s) =>
        s.kind === "condition" ? [{ name: s.name, show: () => lookup.show(s) }] : [],
      ),
    ),
    ruleGroups: computed(() => groups.value.filter((g) => RULE_KINDS.has(g.type))),
    groups: computed(() => groups.value.filter((g) => !RULE_KINDS.has(g.type))),
    pages,
    actions,
    thumbnails,
    isFetching,
    isError,
    isSemanticPending,
    failedMessage: computed(() => (failedGroups.value.length > 0 ? failedGroupsMessage(failedGroups.value) : null)),
    showProUpsell,
    dismissProUpsell,
    canAsk,
    canOpenFamiliar: useCanOpenFamiliar(),
    reading: computed(() => lookup.subject),
    pick: (hit, row) =>
      lookup.show({ kind: hit.kind as SearchKind, id: hit.id, name: hit.name, detail: row?.tie ?? row?.detail ?? null }),
  };
}
