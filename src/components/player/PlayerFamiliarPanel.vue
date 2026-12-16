<template>
  <AskPanelFrame v-slot="{ docked }" :full-sheet="fullSheet">
    <div class="flex h-full min-h-0 w-full flex-col">
      <header class="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
        <div class="flex min-w-0 items-center gap-2">
          <FamiliarAvatar class="size-11" :speaking="false" />
          <h2 class="text-heading font-semibold text-foreground">Familiar</h2>
        </div>
        <div class="flex shrink-0 items-center gap-3">
          <AppButton v-if="items.length > 0" variant="ghost" size="inline" label="Shelf" :active="shelfAsked" :aria-pressed="shelfAsked" data-testid="ask-shelf" @click="shelfAsked = !shelfAsked" />
          <!-- Short on a phone, so the header keeps to one line with Shelf and Close beside it. -->
          <AppButton v-if="items.length > 0" variant="ghost" size="inline" :label="docked ? 'New conversation' : 'New'" aria-label="New conversation" data-testid="ask-new" @click="startOver" />
          <AppButton v-if="!docked" variant="ghost" size="icon-xs" :icon="IconClose" icon-size="md" aria-label="Close the Familiar" data-testid="ask-close" @click="ui.closePanel()" />
        </div>
      </header>

      <p class="shrink-0 truncate border-b border-border/60 px-4 py-1.5 text-caption text-muted-foreground" data-testid="ask-context">
        <span class="font-semibold text-foreground">{{ campaignName }}</span>
        <template v-if="pageTitle"> from {{ pageTitle }}</template>
      </p>

      <div v-if="showShelf" class="min-h-0 flex-1 overflow-y-auto px-3 py-3" data-testid="ask-shelf-view">
        <FamiliarShelf :words="false" audience="player" />
      </div>

      <!-- Kept mounted behind the shelf, so a card keeps its picks. -->
      <div v-show="!showShelf" ref="scroller" class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-3" data-testid="ask-thread">
        <div v-for="item in items" :key="item.id" :data-ask-item="item.id" class="flex flex-col">
          <AskNameCard v-if="item.kind === 'names'" :item="item" @again="item.seed = freshSeed()" />
          <AskRolledCard v-else-if="item.kind === 'rolled'" :item="item" @press="rolls.press(item.id, $event)">
            <template v-if="backstoryForm && hookOf(item) !== null" #actions>
              <AppButton
                variant="primary"
                size="sm"
                class="self-start"
                :class="{ 'min-h-11': isMobile }"
                :disabled="added[item.id] === addedKey(item)"
                :label="added[item.id] === addedKey(item) ? 'Added to backstory' : 'Add to backstory'"
                data-testid="player-add-backstory"
                @click="addToBackstory(item)"
              />
            </template>
          </AskRolledCard>
          <AskTableCard v-else-if="item.kind === 'table'" :item="item" @rolled="(table, roll) => rolledAgain(item.id, table, roll)" />
          <p v-else-if="item.kind === 'error'" class="text-body text-destructive" role="alert">{{ item.message }}</p>
        </div>
      </div>
    </div>
  </AskPanelFrame>
</template>

<script setup lang="ts">
/**
 * The player's Familiar (#1449 round 6, design frame 10): a shelf and the cards rolled from it. It has its own thread
 * and none of the DM's conversation, so there is no path from here to a model at any AI setting: no composer, no
 * transport, no quote. The thread lives as long as the panel does and belongs to one campaign.
 */
import { computed, defineAsyncComponent, nextTick, reactive, ref, shallowRef, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import AskPanelFrame from "@/components/ask/AskPanelFrame.vue";
import FamiliarAvatar from "@/components/ask/FamiliarAvatar.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { usePlayerRollers } from "@/ai/ask/rollers/usePlayerRollers";
import type { AskItem, AskThreadState, NewItem, RolledItem } from "@/composables/ask/askItems";
import { useAskPendingTable } from "@/composables/ask/useAskPendingTable";
import { useAskRolls } from "@/composables/ask/useAskRolls";
import { useIsMobile } from "@/composables/useBreakpoint";
import { IconClose } from "@/lib/icons";
import type { RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import { useAskUiStore } from "@/stores/ui/ask";
import { CHARACTER_BACKSTORY_FORM, useAskFormFillStore } from "@/stores/ui/askFormFill";
import { useCampaignStore } from "@/stores/campaign";

const FamiliarShelf = defineAsyncComponent(() => import("@/components/ask/FamiliarShelf.vue"));
const AskNameCard = defineAsyncComponent(() => import("@/components/ask/AskNameCard.vue"));
const AskRolledCard = defineAsyncComponent(() => import("@/components/ask/AskRolledCard.vue"));
const AskTableCard = defineAsyncComponent(() => import("@/components/ask/AskTableCard.vue"));

const ui = useAskUiStore();
const route = useRoute();
const campaign = useCampaignStore();
const isMobile = useIsMobile();

const freshSeed = () => Math.floor(Math.random() * 0x7fffffff);

// ── the thread ───────────────────────────────────────────────────────────────

const freshThread = (): AskThreadState => ({
  campaignId: campaign.activeCampaignId ?? "none",
  items: reactive<AskItem[]>([]),
  held: new Map(),
  rolls: new Map(),
  sessionId: undefined,
  restored: true,
});
const thread = shallowRef(freshThread());
const items = computed(() => thread.value.items);
let nextId = 0;
function push(item: NewItem, into: AskThreadState = thread.value): AskItem {
  into.items.push({ ...item, id: ++nextId } as AskItem);
  return into.items[into.items.length - 1];
}
const fail = (message: string) => void push({ kind: "error", message });

/** The shelf was asked for back over the cards. */
const shelfAsked = ref(false);
const showShelf = computed(() => shelfAsked.value || items.value.length === 0);
function startOver() {
  thread.value = freshThread();
  shelfAsked.value = false;
}
watch(() => campaign.activeCampaignId, startOver);

const campaignName = computed(() => campaign.activeCampaign?.name ?? "No campaign");
const pageTitle = computed(() => (typeof route.meta.title === "string" ? route.meta.title : null));
/** A Name card is long: on a phone it takes the whole sheet. */
const fullSheet = computed(() => !showShelf.value && items.value.at(-1)?.kind === "names");

// ── rolls ────────────────────────────────────────────────────────────────────

const rollers = usePlayerRollers();
const rolls = useAskRolls({
  items,
  thread: () => thread.value,
  alive: (of) => of === thread.value,
  push,
  canAskInWords: () => false,
  // Nothing here saves, so only a roll that could not be made lands.
  land: (into, _source, _noun, result) => void push({ kind: "error", message: result.parts.find((p) => !p.ok)?.error ?? "That roll did not finish. Try again." }, into),
  startedAt: () => route.fullPath,
  campaignName: () => campaignName.value,
});

watch(
  () => ui.pendingPlayerRoller,
  (pending) => {
    const taken = pending ? ui.takePendingPlayerRoller() : null;
    if (taken === null) return;
    shelfAsked.value = false;
    const { title, roll } = rollers[taken];
    // The source only says that no proposal owns the card, which is so for both of the player's rolls.
    void rolls.start({ source: { kind: "only", generator: "trinket" }, fallbackTitle: title, run: roll });
  },
  { immediate: true },
);

watch(
  () => ui.pendingNames,
  (pending) => {
    const taken = pending ? ui.takePendingNames() : null;
    if (taken === null) return;
    shelfAsked.value = false;
    push({ kind: "names", seed: freshSeed(), ...(taken.cultureId === null ? {} : { cultureId: taken.cultureId }) });
  },
  { immediate: true },
);

/** "Roll again" on a table card: in place, the earlier results kept under it. */
function rolledAgain(itemId: number, table: { name: string; dice: string | null }, roll: RollTableRollResult) {
  const item = items.value.find((i) => i.id === itemId);
  if (item?.kind !== "table") return;
  item.tableName = table.name;
  item.dice = table.dice;
  item.rolls.unshift(roll);
}

useAskPendingTable({
  campaignId: () => campaign.activeCampaignId,
  taken: () => { shelfAsked.value = false; },
  names: (cultureId) => void push({ kind: "names", seed: freshSeed(), cultureId }),
  rolled: (table, roll) => {
    const last = items.value.at(-1);
    if (last?.kind === "table" && last.tableId === table.id) rolledAgain(last.id, table, roll);
    else push({ kind: "table", tableId: table.id, tableName: table.name, dice: table.dice, rolls: [roll] });
  },
  failed: fail,
});

// ── "Add to backstory" ───────────────────────────────────────────────────────

const forms = useAskFormFillStore();
const backstoryForm = computed(() => forms.newest<string, undefined>(CHARACTER_BACKSTORY_FORM));
const hookOf = (item: RolledItem): string | null => {
  const hook = item.parts.find((p) => p.key === "backstory")?.value.trim();
  return hook ? hook : null;
};
/** What was added and to which form: a rerolled hook, or another character's form, may be added again. */
const addedKey = (item: RolledItem) => `${backstoryForm.value?.instance}|${hookOf(item)}`;
const added = ref<Record<number, string>>({});
function addToBackstory(item: RolledItem) {
  const hook = hookOf(item);
  if (hook === null || backstoryForm.value === null) return;
  const key = addedKey(item);
  backstoryForm.value.apply(hook);
  // The write makes the editor again, not the form, so the key still holds.
  added.value = { ...added.value, [item.id]: key };
}

// ── focus and scroll ─────────────────────────────────────────────────────────

// A new card is shown from its top: a Name card is taller than what is left of the sheet.
const scroller = useTemplateRef<HTMLElement>("scroller");
watch(
  () => items.value.length,
  async (length) => {
    if (length === 0) return;
    await nextTick();
    scroller.value?.querySelector<HTMLElement>(`[data-ask-item="${items.value.at(-1)?.id}"]`)?.scrollIntoView?.({ block: "start" });
  },
);
</script>
