import { computed, type Ref } from "vue";
import { useCanAsk } from "@/composables/ask/useCanAsk";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useLookupCommands } from "@/composables/search/useLookupCommands";
import { failedGroupsMessage, useGlobalSearch, type SearchGroup } from "@/composables/useGlobalSearch";
import { matchConditions } from "@/lib/search/lookupSubject";
import type { LookupSource } from "@/lib/search/lookupSource";
import type { SearchKind } from "@/lib/search/searchRoute";
import { useLookupUiStore } from "@/stores/ui/lookup";

/** The kinds that are rules rather than this campaign's own records. */
const RULE_KINDS: ReadonlySet<string> = new Set<SearchKind>(["spell", "monster", "item"]);

/** The DM's Look up (#1437): rules, the campaign's records, pages, actions and the Familiar. */
export function useDmLookupSource(query: Ref<string>): LookupSource {
  const lookup = useLookupUiStore();
  const canAsk = useCanAsk();
  const { ruleset } = useTableRuleset();
  const { data, isFetching, isError, isSemanticPending, showProUpsell, dismissProUpsell, thumbnails } = useGlobalSearch(query);
  const { pages, actions } = useLookupCommands(query);

  const groups = computed<SearchGroup[]>(() =>
    query.value.trim().length >= 2 && !isFetching.value && !isError.value ? (data.value?.groups ?? []) : [],
  );
  const failedGroups = computed(() => data.value?.failedGroups ?? []);

  return {
    placeholder: "Search or ask…",
    boxLabel: "Find a page, record or rule, or ask",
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
    reading: computed(() => lookup.subject),
    pick: (hit, row) =>
      lookup.show({ kind: hit.kind as SearchKind, id: hit.id, name: hit.name, detail: row?.tie ?? row?.detail ?? null }),
  };
}
