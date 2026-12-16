import { computed, type Ref } from "vue";
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { PlayerRecords } from "@/composables/search/usePlayerLookupReads";
import { failedGroupsMessage, type SearchGroup, type SearchThumbnails } from "@/composables/useGlobalSearch";
import { matchPages } from "@/lib/search/lookupCommands";
import type { LookupSource } from "@/lib/search/lookupSource";
import { matchConditions } from "@/lib/search/lookupSubject";
import { playerGroups, playerRowKey, type PlayerRow } from "@/lib/search/playerSearch";
import { useLookupUiStore } from "@/stores/ui/lookup";

/**
 * A player's Search (#1437 y5): their own things, their journal and the table's rules, then the portal's pages. It reads
 * nothing itself: `records` is what `PlayerLookupReads` read, null until something is searched for. No actions, no
 * Familiar and no search by meaning; those are the DM's.
 */
export function usePlayerLookupSource(query: Ref<string>, records: Readonly<Ref<PlayerRecords | null>>): LookupSource {
  const lookup = useLookupUiStore();
  const { offers } = useGameSystem();
  const { ruleset } = useTableRuleset();
  const { sortedNav } = usePlayerNavPrefs();

  const searching = computed(() => query.value.trim().length >= 2);
  const conditions = computed<PlayerRow[]>(() =>
    offers("reliquary")
      ? matchConditions(query.value, ruleset.value).flatMap((s): PlayerRow[] =>
          s.kind === "condition" ? [{ kind: "condition", id: s.name, name: s.name, note: "Condition" }] : [],
        )
      : [],
  );
  const rows = computed(() => (searching.value ? [...conditions.value, ...(records.value?.rows ?? [])] : []));
  const byKey = computed(() => new Map(rows.value.map((row) => [playerRowKey(row), row])));
  const groups = computed<SearchGroup[]>(() => playerGroups(rows.value, query.value));
  const nothingYet = computed(() => searching.value && groups.value.length === 0);

  return {
    placeholder: "Search your things, journal and rules…",
    boxLabel: "Search your character, journal and rules",
    boxNote: null,
    kindLabels: false,
    groupsHeading: null,
    conditions: computed(() => []),
    ruleGroups: computed(() => []),
    groups,
    pages: computed(() => matchPages(sortedNav.value, query.value)),
    actions: computed(() => []),
    thumbnails: computed<SearchThumbnails>(() =>
      Object.fromEntries(rows.value.flatMap((row) => (row.image ? [[playerRowKey(row), row.image]] : []))),
    ),
    // What has arrived is shown while the rest loads; only an empty list waits.
    isFetching: computed(() => nothingYet.value && (records.value === null || records.value.loading)),
    isError: computed(() => nothingYet.value && !!records.value?.allFailed),
    isSemanticPending: computed(() => false),
    failedMessage: computed(() => {
      const failed = searching.value ? (records.value?.failed ?? []) : [];
      return failed.length > 0 ? failedGroupsMessage(failed) : null;
    }),
    showProUpsell: computed(() => false),
    dismissProUpsell: () => {},
    canAsk: computed(() => false),
    canOpenFamiliar: computed(() => false),
    reading: computed(() => lookup.playerSubject),
    pick: (hit) => {
      const row = byKey.value.get(hit.id);
      if (row) lookup.showRow(row);
    },
  };
}
