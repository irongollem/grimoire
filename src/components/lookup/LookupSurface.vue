<template>
  <!-- In the dock the box sits above the tabs' shared body, so it is there on all three tabs. -->
  <Teleport to="#side-dock-box" defer :disabled="!docked">
    <div class="shrink-0 border-b border-border px-3.5 py-3">
      <div class="relative">
        <IconSearch class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <AppInput
          ref="input"
          :model-value="query"
          tone="default"
          size="body"
          :placeholder="canAskHere ? 'Search or ask…' : 'Search…'"
          :aria-label="canAskHere ? 'Find a page, record or rule, or ask' : 'Find a page, record or rule'"
          class="pl-7 pr-12"
          data-testid="lookup-box"
          @update:model-value="type"
          @keydown.escape.stop.prevent="onEscape"
          @keydown.down.prevent="moveFocus(1)"
          @keydown.up.prevent="moveFocus(-1)"
          @keydown.enter.prevent="onEnter"
        />
        <KeyCap v-if="docked" class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">{{ openCombo }}</KeyCap>
        <AppButton
          v-else-if="query"
          variant="ghost"
          size="icon-xs"
          class="absolute right-2 top-1/2 -translate-y-1/2"
          :icon="IconClose"
          aria-label="Clear search"
          @click="clear"
        />
      </div>
      <p v-if="wordsOnly" class="mt-1 text-caption text-ink-caution" data-testid="lookup-words-only">
        Smart search is off: matching words only
      </p>
    </div>
  </Teleport>

  <Teleport to="#side-dock-body" defer :disabled="!docked">
    <div v-show="!docked || lookup.open" class="flex min-h-0 flex-1 flex-col" aria-label="Look up" data-testid="lookup-panel">
      <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto">
        <LookupDetail
          v-if="lookup.subject"
          class="p-3"
          :subject="lookup.subject"
          @back="lookup.clearSubject()"
          @navigate="emit('leave')"
        />
        <template v-else>
          <template v-if="conditionRows.length > 0 || ruleGroups.length > 0">
            <div class="px-3 pt-2 pb-1 text-label-lg font-semibold text-foreground">Rules</div>
            <LookupCommandRows
              v-if="conditionRows.length > 0"
              :rows="conditionRows"
              :focused-index="focusedIndex"
              :touch="!docked"
              @pick="activate($event)"
              @hover="focusedIndex = $event"
            />
            <SearchResultList
              v-if="ruleGroups.length > 0"
              kind-labels
              selectable
              :groups="ruleGroups"
              :thumbnails="thumbnails"
              :density="density"
              :focused-index="focusedIndex - starts.rules"
              :is-semantic-pending="campaignGroups.length === 0 && isSemanticPending"
              :failed-message="campaignGroups.length === 0 ? partialFailure : null"
              @pick="showHit"
              @hover="focusedIndex = starts.rules + $event"
            />
          </template>

          <div v-if="campaignGroups.length > 0" class="px-3 pt-2 pb-1 text-label-lg font-semibold text-foreground">In this campaign</div>
          <div v-if="searchState" class="flex items-center justify-center gap-2 px-3 py-3 text-center text-caption text-muted-foreground">
            <BannerLoader v-if="searchState.busy" class="h-3.5" />
            {{ searchState.text }}
          </div>
          <SearchResultList
            kind-labels
            selectable
            :groups="campaignGroups"
            :thumbnails="thumbnails"
            :density="density"
            :focused-index="focusedIndex - starts.campaign"
            :is-semantic-pending="isSemanticPending"
            :failed-message="partialFailure"
            :show-pro-upsell="showProUpsell"
            @pick="showHit"
            @hover="focusedIndex = starts.campaign + $event"
            @navigate="emit('leave')"
            @dismiss-upsell="dismissProUpsell"
          />

          <LookupCommandRows
            v-if="pageRows.length > 0"
            heading="Pages"
            :rows="pageRows"
            :focused-index="focusedIndex - starts.pages"
            :touch="!docked"
            @pick="activate(starts.pages + $event)"
            @hover="focusedIndex = starts.pages + $event"
          />
          <LookupCommandRows
            v-if="actionRows.length > 0"
            heading="Actions"
            :rows="actionRows"
            :focused-index="focusedIndex - starts.actions"
            :touch="!docked"
            @pick="activate(starts.actions + $event)"
            @hover="focusedIndex = starts.actions + $event"
          />
          <AskSearchRow
            v-if="canAsk"
            :query="query"
            :touch="!docked"
            :focused="focusedIndex === starts.ask"
            @ask="askFamiliar"
            @mouseenter="focusedIndex = starts.ask"
          />
        </template>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
/**
 * The search-or-ask box and what it finds (#1437): rules, the campaign's records, pages, actions and the Familiar,
 * as one keyboard list. A record or a condition is read here; `LookupPanel` decides dock or phone sheet and carries
 * out what an action names.
 */
import { computed, defineAsyncComponent, ref, useTemplateRef, watch } from "vue";
import { useRouter } from "vue-router";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import type { AppInputHandle } from "@/components/common/controls/fieldVariants";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import AskSearchRow from "@/components/ask/AskSearchRow.vue";
import SearchResultList from "@/components/layout/SearchResultList.vue";
import LookupCommandRows from "@/components/lookup/LookupCommandRows.vue";
import { useCanAskInWords } from "@/composables/ask/useFamiliarAccess";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useLookupCommands } from "@/composables/search/useLookupCommands";
import { failedGroupsMessage, useGlobalSearch, type SearchGroup } from "@/composables/useGlobalSearch";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import { IconClose, IconSearch } from "@/lib/icons";
import type { LookupCommand } from "@/lib/search/lookupCommands";
import { matchConditions } from "@/lib/search/lookupSubject";
import type { SearchKind } from "@/lib/search/searchRoute";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useLookupUiStore } from "@/stores/ui/lookup";

// The readers (spell, monster, item and NPC sheets) load when something is first read, not with every page.
const LookupDetail = defineAsyncComponent(() => import("@/components/lookup/LookupDetail.vue"));

/** The kinds that are rules rather than this campaign's own records. */
const RULE_KINDS: ReadonlySet<string> = new Set<SearchKind>(["spell", "monster", "item"]);

const { docked = false } = defineProps<{
  /** In the side dock; otherwise in the phone's sheet. */
  docked?: boolean;
}>();
const query = defineModel<string>("query", { required: true });
const emit = defineEmits<{
  /** The reader is going to another page or another surface: a phone's sheet closes. */
  leave: [];
  run: [name: NonNullable<LookupCommand["run"]>];
}>();

const router = useRouter();
const lookup = useLookupUiStore();
const ask = useAskUiStore();
const appUi = useAppUiStore();
const canAskHere = useCanAskInWords();
const { ruleset } = useTableRuleset();
const openCombo = formatCombo("mod+k", isMacPlatform());
const campaign = useCampaignStore();
const auth = useAuthStore();
/** A DM's campaign with no AI is searched by words alone (#1449), and is told so where they type. */
const wordsOnly = computed(() => auth.isDM && campaign.activeCampaignId !== null && campaign.aiLevel === "none");

const { data, isFetching, isError, isSemanticPending, showProUpsell, dismissProUpsell, thumbnails } = useGlobalSearch(query);
const { pages, actions } = useLookupCommands(query);

/** Records are searched from two characters, and a question needs as many. */
const searching = computed(() => query.value.trim().length >= 2);
const canAsk = computed(() => canAskHere.value && searching.value);
const density = computed(() => (docked ? "compact" : "touch"));

const groups = computed<SearchGroup[]>(() =>
  searching.value && !isFetching.value && !isError.value ? (data.value?.groups ?? []) : [],
);
const ruleGroups = computed(() => groups.value.filter((g) => RULE_KINDS.has(g.type)));
const campaignGroups = computed(() => groups.value.filter((g) => !RULE_KINDS.has(g.type)));
const failedGroups = computed(() => data.value?.failedGroups ?? []);
const partialFailure = computed(() => (failedGroups.value.length > 0 ? failedGroupsMessage(failedGroups.value) : null));

const conditions = computed(() =>
  matchConditions(query.value, ruleset.value).flatMap((s) => (s.kind === "condition" ? [s] : [])),
);
const conditionRows = computed(() => conditions.value.map((c) => ({ id: c.name, label: c.name, note: "Condition" })));
const pageRows = computed(() => pages.value.map((c) => ({ id: c.id, label: c.label, note: c.detail })));
const actionRows = computed(() => actions.value.map((c) => ({ id: c.id, label: c.label, note: c.detail })));

const hitsOf = (list: SearchGroup[]) =>
  list.flatMap((g) => g.items.map((item) => ({ kind: item.kind ?? g.type, id: item.id, name: item.name })));

/** Every row on screen, in screen order: the one list the arrow keys walk. */
const rows = computed<(() => void)[]>(() => [
  ...conditions.value.map((c) => () => lookup.show(c)),
  ...hitsOf(ruleGroups.value).map((hit) => () => showHit(hit)),
  ...hitsOf(campaignGroups.value).map((hit) => () => showHit(hit)),
  ...pages.value.map((c) => () => follow(c)),
  ...actions.value.map((c) => () => follow(c)),
  ...(canAsk.value ? [askFamiliar] : []),
]);

/** Where each block starts in `rows`; the conditions start at 0. */
const starts = computed(() => {
  const rules = conditions.value.length;
  const campaign = rules + hitsOf(ruleGroups.value).length;
  const pagesStart = campaign + hitsOf(campaignGroups.value).length;
  const actionsStart = pagesStart + pages.value.length;
  return { rules, campaign, pages: pagesStart, actions: actionsStart, ask: actionsStart + actions.value.length };
});

/** What stands where the records will be while there are none to show. */
const searchState = computed<{ text: string; busy: boolean } | null>(() => {
  if (!searching.value) {
    return rows.value.length === 0 ? { text: "Type at least 2 characters to search", busy: false } : null;
  }
  if (isFetching.value) return { text: "Searching…", busy: true };
  // Every read failed: the search is down, which is not "no matches".
  if (isError.value) return { text: "Search failed. Try again.", busy: false };
  if (groups.value.length > 0) return null;
  // Keyword found nothing but the by-meaning tier may still: not "No results" yet.
  if (isSemanticPending.value) return { text: "Searching by meaning…", busy: true };
  if (partialFailure.value) return { text: partialFailure.value, busy: false };
  const otherRows = conditions.value.length + pages.value.length + actions.value.length;
  return otherRows === 0 ? { text: `No results for "${query.value.trim()}"`, busy: false } : null;
});

const focusedIndex = ref(-1);
watch([query, groups], () => {
  focusedIndex.value = -1;
});

function moveFocus(delta: number) {
  const length = rows.value.length;
  if (lookup.subject || length === 0) return;
  // Up from the box (no row focused) is the last row.
  const from = focusedIndex.value < 0 && delta < 0 ? 0 : focusedIndex.value;
  focusedIndex.value = (from + delta + length) % length;
}

function activate(index: number) {
  rows.value[index]?.();
}

function showHit(hit: { kind: string; id: string; name: string }) {
  const item = groups.value.flatMap((g) => g.items).find((i) => i.id === hit.id);
  lookup.show({ kind: hit.kind as SearchKind, id: hit.id, name: hit.name, detail: item?.tie ?? item?.detail ?? null });
}

function follow(command: LookupCommand) {
  if (command.to !== undefined) {
    query.value = "";
    void router.push(command.to);
    emit("leave");
  } else if (command.run !== undefined) {
    // Cleared so a second Enter cannot land on the opposite action ("Start session" becomes "End session").
    query.value = "";
    emit("run", command.run);
  }
}

/** The words go with the question; the Familiar takes the dock (or the phone's sheet) from here. */
function askFamiliar() {
  ask.openPanel(query.value);
  query.value = "";
  lookup.closePanel();
}

/** Mod+Enter asks; plain Enter takes the focused row, else the first one. It never asks without being aimed at. */
function onEnter(event: KeyboardEvent) {
  // Another tab has the dock: the rows are out of sight, so Enter only brings them forward.
  if (docked && !lookup.open) return lookup.openPanel();
  if ((event.metaKey || event.ctrlKey) && canAsk.value) return askFamiliar();
  if (lookup.subject) return;
  if (focusedIndex.value >= 0) return activate(focusedIndex.value);
  // While records are still on their way only a condition keeps its place at the top.
  if (searching.value && isFetching.value && conditions.value.length === 0) return;
  if (rows.value.length > (canAsk.value ? 1 : 0)) activate(0);
}

function type(value: string | number | null | undefined) {
  // The model is the parent's: it reads back the old value until the parent has drawn again.
  const typed = String(value ?? "");
  query.value = typed;
  lookup.clearSubject();
  if (typed && !lookup.open) lookup.openPanel();
}

const input = useTemplateRef<AppInputHandle>("input");

function onEscape() {
  if (lookup.subject) return lookup.clearSubject();
  lookup.closePanel();
  ask.closePanel();
  appUi.chatOpen = false;
  input.value?.el?.blur();
}

function clear() {
  query.value = "";
  input.value?.focus();
}

const scroller = useTemplateRef<HTMLElement>("scroller");
watch(
  () => lookup.subject,
  () => {
    if (scroller.value) scroller.value.scrollTop = 0;
  },
);

defineExpose({ focus: () => input.value?.focus() });
</script>
