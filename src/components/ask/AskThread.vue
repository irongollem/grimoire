<template>
  <div ref="scroller" class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-3" data-testid="ask-thread">
    <div v-for="item in items" :key="item.id" :data-ask-item="item.id" class="flex flex-col">
      <!-- The DM's words, right-aligned and in the hand. -->
      <div v-if="item.kind === 'user'" class="flex justify-end">
        <span data-hand="text" class="max-w-[85%] whitespace-pre-line bg-muted/50 px-3 py-1.5 text-right text-base leading-6" data-testid="ask-user-message">{{ item.text }}</span>
      </div>
      <AskReply
        v-else-if="item.kind === 'reply'"
        :text="item.text"
        :who="item.who"
        :replayable="replayable && !(running && item === items.at(-1))"
        :playing="playingText !== null && playingText === item.text"
        @replay="emit('replay', item.text)"
      />
      <AskReply
        v-else-if="item.kind === 'ask'"
        :text="item.question"
        :choices="item.choices"
        :answered="item.answered"
        @choose="emit('choose', item.id, $event)"
      />
      <AskRead v-else-if="item.kind === 'read'" :records="item.records" />
      <AskIdeas v-else-if="item.kind === 'ideas'" :ai-off="aiOff" :ideas="item.ideas" :handed-off="item.handedOff" @hand-off="emit('hand-off', item.id, $event)" />
      <AskPending
        v-else-if="item.kind === 'proposal' && item.state !== 'quote' && item.state !== 'cancelled' && generatorAction(item)"
        :state="item.state"
        :action="generatorAction(item) ?? ''"
        :asked="item.proposal.concept"
        :credits="item.credits"
        :editable="isHeldKind(item.proposal.generator)"
        :kept="item.kept"
        :noun="askGenerator(item.proposal.generator)?.noun"
        :landed-at="item.landedAt"
        :landed-name="landedName(item.landedAt)"
        @jump="jumpTo"
      >
        <!-- Opened again from the fold: change an option, then "Again" below runs with it. -->
        <template v-if="item.state === 'previewing'" #options>
          <div class="flex flex-col gap-2.5">
            <AskConceptBox
              v-if="item.origin === 'button' && askGenerator(item.proposal.generator)?.concept"
              :field="askGenerator(item.proposal.generator)!.concept!"
              :model-value="item.proposal.concept"
              :noun="askGenerator(item.proposal.generator)?.noun ?? ''"
              @update:model-value="emit('concept', item.id, $event)"
            />
            <AskForm
              v-if="askGenerator(item.proposal.generator)"
              :generator="askGenerator(item.proposal.generator)!"
              :inputs="item.proposal.inputs"
              :boxed="item.origin === 'button' && !!askGenerator(item.proposal.generator)?.concept"
              @update="emit('adjust', item.id, $event)"
            />
          </div>
        </template>
      </AskPending>
      <AskQuoteCard
        v-else-if="item.kind === 'proposal'"
        :item="item"
        :adapters="adapters"
        :ai-off="aiOff"
        @confirm="emit('confirm', item.id)"
        @cancel="emit('cancel', item.id)"
        @adjust="emit('adjust', item.id, $event)"
        @concept="emit('concept', item.id, $event)"
        @roll="emit('roll', item.id)"
        @write-with-ai="emit('write-with-ai', item.id)"
        @decide="(key, on) => emit('decide', item.id, key, on)"
        @credits="emit('credits', $event)"
        @upgrade="emit('upgrade')"
      />
      <AskPreviewCard
        v-else-if="item.kind === 'preview'"
        :item="item"
        :action="proposalAction(item.proposalItemId)"
        :noun="proposalNoun(item.proposalItemId)"
        :again="againFor(item.proposalItemId)"
        :ai-off="aiOff"
        @create="emit('create', item.id)"
        @again="emit('again', item.id)"
        @act="(section, row) => emit('act', item.id, section, row)"
        @discard="emit('discard', item.id)"
        @pick="(key, value) => emit('pick', item.id, key, value)"
      />
      <AskRolledCard
        v-else-if="item.kind === 'rolled'"
        :item="item"
        :flesh-credits="fleshCredits(item)"
        :ai-off="aiOff"
        @press="emit('roll-press', item.id, $event)"
      />
      <AskTableCard v-else-if="item.kind === 'table'" :item="item" @rolled="(table, roll) => emit('rolled', item.id, table, roll)" />
      <AskNameCard v-else-if="item.kind === 'names'" :item="item" @again="emit('names-again', item.id)" />
      <AskWeatherCard v-else-if="item.kind === 'weather'" />
      <component :is="advisorCard(item.advisor)" v-else-if="item.kind === 'advisor'" :item="item" />
      <AskReportCard v-else-if="item.kind === 'report'" :report="item.report" @review="emit('review', item.report)" />
      <p v-else-if="item.kind === 'confirmed'" class="text-caption text-muted-foreground">{{ item.text }}</p>
      <AskResultCard
        v-else-if="item.kind === 'result'"
        :item="item"
        :ai-off="aiOff"
        @retry="emit('retry', item.id, $event)"
        @leave="emit('leave', item.id, $event)"
      />
      <AskUpsell v-else-if="item.kind === 'upsell'" @credits="emit('credits', 1)" @upgrade="emit('upgrade')" />
      <AskWalkQuestion
        v-else-if="item.kind === 'walk-question'"
        :item="item"
        :progress="walk?.progress ?? []"
        @decide="emit('walk-decide')"
        @ideas="emit('walk-ideas')"
        @skip="emit('walk-skip', item.stop)"
      />
      <AskWalkChoose v-else-if="item.kind === 'walk-choose'" :item="item" @choose="emit('walk-way', item.id, $event)" />
      <AskWalkBlock
        v-else-if="item.kind === 'walk-block'"
        :item="item"
        :pitch-written="walk?.pitchWritten ?? false"
        :species-kept="walk?.speciesKept ?? false"
        :ai-off="aiOff"
        @write="emit('walk-write', item.id, $event)"
        @enhance="emit('walk-enhance', item.id, $event)"
        @again="emit('walk-again', item.id)"
        @next="emit('walk-next', item.id)"
        @skip="emit('walk-skip', item.stop)"
      />
      <p v-else-if="item.kind === 'error'" class="text-body text-destructive" role="alert">{{ item.message }}</p>
    </div>
    <div v-if="running" class="flex items-center gap-2 text-caption text-muted-foreground" data-testid="ask-running">
      <BannerLoader class="h-3.5" />
      Thinking…
    </div>
  </div>
</template>

<script setup lang="ts">
/** The conversation: one block per thing said, drawn by kind. It holds no state; the conversation does. */
import { defineAsyncComponent, nextTick, ref, watch, type Component } from "vue";
import type { AskChoice, AskReportDraft } from "@edge-shared/agent/askContract";
import { isPreviewAdapter } from "@/lib/ask/askAdapter";
import type { AskAdapters } from "@/ai/ask/useAskAdapters";
import type { AskItem } from "@/composables/ask/useAskConversation";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AskReply from "@/components/ask/AskReply.vue";
import AskRead from "@/components/ask/AskRead.vue";
import AskIdeas from "@/components/ask/AskIdeas.vue";
import AskQuoteCard from "@/components/ask/AskQuoteCard.vue";
import AskPending from "@/components/ask/AskPending.vue";
import AskPreviewCard from "@/components/ask/AskPreviewCard.vue";
import AskConceptBox from "@/components/ask/AskConceptBox.vue";
import AskForm from "@/components/ask/AskForm.vue";
import AskRolledCard from "@/components/ask/AskRolledCard.vue";
import type { RolledItem, RolledPress } from "@/composables/ask/askItems";
import { askGenerator } from "@edge-shared/agent/askContract";
import { canAnimate } from "@/lib/motion";
import AskResultCard from "@/components/ask/AskResultCard.vue";
import AskWalkChoose from "@/components/ask/AskWalkChoose.vue";
import AskReportCard from "@/components/ask/AskReportCard.vue";
import AskUpsell from "@/components/ask/AskUpsell.vue";
import AskWalkQuestion from "@/components/ask/AskWalkQuestion.vue";
import AskWalkBlock from "@/components/ask/AskWalkBlock.vue";
import type { AskWalkView } from "@/lib/ask/askWalkCopy";
import type { AdvisorId } from "@/lib/ask/askAdvisor";
import type { RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import type { WalkStopRef } from "@/lib/canon/canonWalk";

// A rolled table brings the reads of what its entries name, so its card loads when there is one.
const AskTableCard = defineAsyncComponent(() => import("@/components/ask/AskTableCard.vue"));
// The Weather card brings the calendar and the weather engine, so it loads when there is one.
const AskWeatherCard = defineAsyncComponent(() => import("@/components/ask/AskWeatherCard.vue"));
// An advisor card brings its own maths (the spell advisor's rules, the CR method, the encounter difficulty), so each loads when there is one.
const ADVISOR_CARDS = import.meta.glob("./advisors/Advisor*Card.vue");
const advisorComponents = new Map<AdvisorId, Component>();
function advisorCard(id: AdvisorId): Component {
  let card = advisorComponents.get(id);
  if (!card) {
    const file = `./advisors/Advisor${id.replace(/(^|-)(\w)/g, (_m, _dash, letter: string) => letter.toUpperCase())}Card.vue`;
    const load = ADVISOR_CARDS[file];
    if (!load) throw new Error(`No card for advisor ${id}`);
    card = defineAsyncComponent(load as () => Promise<Component>);
    advisorComponents.set(id, card);
  }
  return card;
}
// The Name card brings the name engine and the reads of cultures, places and people, so it loads when there is one.
const AskNameCard = defineAsyncComponent(() => import("@/components/ask/AskNameCard.vue"));

const { items, adapters, running = false, replayable = false, playingText = null, walk = undefined, aiOff = false } = defineProps<{
  items: AskItem[];
  adapters: AskAdapters;
  running?: boolean;
  /** Ooru's voice is on, so a finished reply may be read again. */
  replayable?: boolean;
  /** The reply being read on its speaker button, to show Stop on it. */
  playingText?: string | null;
  /** "Design it with me" (#1282), while it has something to show. */
  walk?: AskWalkView;
  /** The campaign is short of Everything: cards already here keep what was made and offer nothing that asks a model. */
  aiOff?: boolean;
}>();
const emit = defineEmits<{
  choose: [itemId: number, choice: AskChoice];
  replay: [text: string];
  "hand-off": [itemId: number, index: number];
  confirm: [itemId: number];
  cancel: [itemId: number];
  adjust: [itemId: number, inputs: Record<string, unknown>];
  concept: [itemId: number, text: string];
  roll: [itemId: number];
  "write-with-ai": [itemId: number];
  "roll-press": [itemId: number, press: RolledPress];
  create: [previewId: number];
  again: [previewId: number];
  act: [previewId: number, section: number, row: number];
  discard: [previewId: number];
  pick: [previewId: number, key: string, value: string];
  decide: [itemId: number, key: string, on: boolean];
  retry: [itemId: number, index: number];
  leave: [itemId: number, index: number];
  credits: [needed: number];
  upgrade: [];
  review: [report: AskReportDraft];
  rolled: [itemId: number, table: { name: string; dice: string | null }, roll: RollTableRollResult];
  "names-again": [itemId: number];
  "walk-way": [itemId: number, way: "sections" | "story"];
  "walk-decide": [];
  "walk-ideas": [];
  "walk-skip": [stop: WalkStopRef];
  "walk-write": [blockId: number, text: string];
  "walk-enhance": [blockId: number, text: string];
  "walk-again": [blockId: number];
  "walk-next": [blockId: number];
}>();

const scroller = ref<HTMLElement | null>(null);

/** The quote card's action ("Create NPC"), or null for a generator this build does not know. */
function generatorAction(item: Extract<AskItem, { kind: "proposal" }>): string | null {
  return askGenerator(item.proposal.generator)?.action ?? null;
}

/** A generator whose result is held for a yes: its folded line can be opened again to change an option. */
function isHeldKind(generator: string): boolean {
  const adapter = adapters.adapterFor(generator);
  return adapter !== undefined && isPreviewAdapter(adapter);
}

/** The proposal a held generation belongs to. */
function proposalOf(id: number): Extract<AskItem, { kind: "proposal" }> | undefined {
  return items.find((i): i is Extract<AskItem, { kind: "proposal" }> => i.id === id && i.kind === "proposal");
}

/** What the held generation's primary button says: the generator's own word for it, else its action ("Create encounter"). */
function proposalAction(id: number): string {
  const proposal = proposalOf(id);
  const generator = proposal ? askGenerator(proposal.proposal.generator) : undefined;
  return generator?.createAction ?? generator?.action ?? "Create";
}

/** What the held generation's generator calls one thing it makes ("quest"). */
function proposalNoun(id: number): string | undefined {
  const proposal = proposalOf(id);
  return proposal ? askGenerator(proposal.proposal.generator)?.noun : undefined;
}

/** What another generation would cost now, from the adapter's own quote of the inputs as they stand. */
function againFor(id: number): { price: number | null; blocked: boolean } {
  const proposal = proposalOf(id);
  const quote = proposal ? adapters.adapterFor(proposal.proposal.generator)?.quote(proposal.proposal, proposal.choices) : undefined;
  return { price: quote?.total ?? null, blocked: quote?.block != null };
}

/** What handing a rolled card to the AI card would cost: the owning proposal's quote total, or null (no proposal, no price yet). */
function fleshCredits(item: RolledItem): number | null {
  if (item.source.kind !== "proposal") return null;
  const proposalItemId = item.source.proposalItemId;
  const proposal = proposalOf(proposalItemId);
  return (proposal ? adapters.adapterFor(proposal.proposal.generator)?.quote(proposal.proposal, proposal.choices).total : null) ?? null;
}

/** The name a run landed under, for the link it leaves behind. */
function landedName(id: number | undefined): string | null {
  if (id === undefined) return null;
  const landed = items.find((i) => i.id === id);
  return landed?.kind === "result" ? landed.name : null;
}

/**
 * A card a button opened takes focus: its concept box, or its first field when it has none, so a keyboard user who
 * pressed Suggest (from inside a sheet, or anywhere) is in the card without hunting for the dock. A record picker is
 * skipped: it opens its list when focused, which would cover the card's own buttons (the Wilderness card's Where).
 */
function focusCard(id: number) {
  const card = scroller.value?.querySelector<HTMLElement>(`[data-ask-item="${id}"]`);
  const fields = card?.querySelectorAll<HTMLElement>("textarea, input, select, [role=combobox], button:not([disabled])") ?? [];
  Array.from(fields).find((field) => field.closest('[data-field="combobox"]') === null)?.focus({ preventScroll: true });
}

/** Down to where a run landed. */
function jumpTo(id: number) {
  const target = scroller.value?.querySelector<HTMLElement>(`[data-ask-item="${id}"]`);
  if (target) target.scrollIntoView({ block: "start", behavior: canAnimate(target) ? "smooth" : "auto" });
}

// Keep the newest line in view as it is written.
watch(
  () => [items.length, items.at(-1)?.kind === "reply" ? (items.at(-1) as Extract<AskItem, { kind: "reply" }>).text.length : 0],
  async () => {
    await nextTick();
    // A card a button opened is to be filled in from its first field, so it is shown from its top, not its foot.
    const last = items.at(-1);
    if (last?.kind === "proposal" && last.origin === "button") {
      jumpTo(last.id);
      focusCard(last.id);
    }
    else scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
  },
);
</script>
