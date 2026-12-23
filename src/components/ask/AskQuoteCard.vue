<template>
  <p v-if="item.state === 'cancelled'" class="text-caption text-muted-foreground" data-testid="ask-cancelled">Cancelled. Nothing was spent.</p>

  <section
    v-else-if="generator && (item.state === 'quote' || item.state === 'running')"
    class="flex flex-col gap-2.5 border border-border bg-card px-3 py-2.5"
    :aria-label="generator.action"
    data-testid="ask-quote"
  >
    <h3 class="text-label-lg font-semibold text-gold-500">{{ generator.action }}</h3>
    <!-- A card a button opened starts with the DM's own words: the generator's first field. A proposal from the model shows what it understood. -->
    <AskConceptBox
      v-if="conceptField"
      :field="conceptField"
      :model-value="item.proposal.concept"
      :noun="generator.noun"
      :disabled="item.state !== 'quote'"
      data-testid="ask-concept"
      @update:model-value="emit('concept', $event)"
    />
    <p v-else-if="item.proposal.concept && !aiOff" class="whitespace-pre-line text-caption text-muted-foreground">{{ item.proposal.concept }}</p>

    <!-- A generator that works in its own screen has nothing to quote: Ask opens it with the request filled in. -->
    <template v-if="screen">
      <p class="text-body">This one works in its own screen.</p>
      <AiOffNotice v-if="aiOff" />
      <AppButton v-else variant="primary" size="sm" class="self-start" :label="generator.action" @click="openScreen(screen)" />
    </template>

    <!-- Its adapter file is still arriving (it loads when the card first needs it): the card waits, it does not say no. -->
    <p v-else-if="!adapter && adapters.hasAdapter(item.proposal.generator)" class="text-caption text-muted-foreground" data-testid="ask-loading">Reading the form…</p>

    <template v-else-if="!adapter">
      <p class="text-body">I can't run that one from here yet.</p>
      <AppButton v-if="pageRoute" variant="link" size="inline-body" class="self-start" label="Open its page" :to="pageRoute" />
    </template>

    <template v-else-if="quote">
      <!-- A card a button opened reads concept, form, ledger, total, buttons; one the model proposed keeps ledger, total, Adjust's form, buttons. -->
      <AskForm v-if="item.origin === 'button' && item.state === 'quote'" :generator="generator" :inputs="item.proposal.inputs" :boxed="conceptField !== null" :ai-off="aiOff" @update="emit('adjust', $event)" />
      <!-- The ledger: what Ask understood, and what each part costs. -->
      <dl class="flex flex-col gap-1 text-body">
        <div v-for="line in ledgerLines" :key="line.choice?.key ?? line.label" class="flex items-baseline gap-2">
          <!-- A line that changes a record that already exists is the DM's yes or no; it is written only while ticked. -->
          <template v-if="line.choice">
            <dt class="min-w-0 flex-1">
              <AppCheckbox
                :model-value="line.choice.on"
                size="sm"
                data-testid="ask-line-choice"
                @update:model-value="emit('decide', line.choice.key, $event === true)"
              >
                <span class="text-muted-foreground">{{ line.label }}</span>
                <span :class="['ml-2', line.choice.on ? '' : 'text-muted-foreground line-through']">{{ line.value }}</span>
              </AppCheckbox>
            </dt>
          </template>
          <template v-else>
            <dt class="text-muted-foreground">{{ line.label }}</dt>
            <dd class="min-w-0 flex-1 truncate">{{ line.value }}</dd>
            <dd v-if="line.credits !== null" class="shrink-0 tabular-nums">{{ line.credits }}</dd>
          </template>
        </div>
      </dl>
      <template v-if="item.origin !== 'button'">
        <div v-if="!aiOff && canAsk" class="flex items-baseline justify-between border-t border-foreground/60 pt-1 text-body font-semibold" data-testid="ask-total">
          <span>Total</span>
          <span class="tabular-nums">{{ totalText }}</span>
        </div>
        <AskForm v-if="adjusting && item.state === 'quote'" :generator="generator" :inputs="item.proposal.inputs" :ai-off="aiOff" @update="emit('adjust', $event)" />
      </template>

      <!-- The price and the button. On a phone, for a card a button opened, they stay at the foot of the sheet while the form scrolls. -->
      <div :class="pinned ? 'sticky bottom-0 -mx-3 -mb-2.5 flex flex-col gap-2 border-t border-border bg-card px-3 pb-2.5 pt-2' : 'flex flex-col gap-2.5'" data-testid="ask-foot">
        <div v-if="item.origin === 'button' && !aiOff && canAsk" class="flex items-baseline justify-between border-t border-foreground/60 pt-1 text-body font-semibold" data-testid="ask-total">
          <span>Total</span>
          <span class="tabular-nums">{{ totalText }}</span>
        </div>

        <!-- A gate that says no replaces the gilt button with its reason, and the way past it. Roll is not behind it: it spends nothing. -->
        <div v-if="blocked" class="flex flex-col gap-1.5" role="alert" data-testid="ask-block">
          <p class="text-body">{{ quote.block?.message }}</p>
          <div v-if="quote.block?.reason === 'credits'" class="flex gap-2">
            <AppButton variant="primary" size="sm" label="Get credits" @click="emit('credits', quote.total ?? 1)" />
          </div>
          <div v-else-if="quote.block?.reason === 'quota'" class="flex gap-2">
            <AppButton variant="primary" size="sm" label="Upgrade to Pro" @click="emit('upgrade')" />
          </div>
        </div>
        <!-- A card with a no-AI route has two at its foot: Roll (free, always) and Write it with AI (only where a model may be asked, never greyed). -->
        <div v-if="!blocked || canRoll" class="flex flex-wrap items-center gap-2">
          <AppButton
            v-if="canRoll && !working"
            variant="primary"
            size="sm"
            :icon="IconDice"
            :class="{ 'min-h-11': pinned }"
            label="Roll · free"
            :disabled="rollWaiting"
            data-testid="ask-roll"
            @click="emit('roll')"
          />
          <!-- The second route of a roll-only card: the generator that asks a model, at the price of its own card. Hidden, never greyed. -->
          <AppButton
            v-if="writeWithAiText !== null && !working"
            variant="outline"
            size="sm"
            :class="{ 'min-h-11': pinned }"
            :label="writeWithAiText"
            data-testid="ask-write-with-ai"
            @click="emit('write-with-ai')"
          />
          <AppButton
            v-if="canAsk && !aiOff && !blocked"
            :variant="canRoll ? 'outline' : 'primary'"
            size="sm"
            :loading="working || waitingForPrice"
            :disabled="working || waitingForPrice || waitingForWords"
            :class="{ 'min-h-11': pinned }"
            data-testid="ask-confirm"
            @click="emit('confirm')"
          >
            {{ working ? "Working…" : buttonText(generator) }}
          </AppButton>
          <AppButton v-if="!working && item.origin !== 'button'" variant="subtle" size="sm" label="Adjust" :active="adjusting" @click="adjusting = !adjusting" />
          <AppButton v-if="!working" variant="ghost" size="sm" label="Cancel" data-testid="ask-cancel" @click="emit('cancel')" />
        </div>
        <!-- Nothing here can be rolled and no model may be asked: the card says so rather than offering a button that does nothing. -->
        <AiOffNotice v-if="aiOff && !canRoll" />
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
/**
 * What a proposed generator will cost, drawn from the generator's own adapter (so the price and the gates are the
 * page's). Nothing has run: only the gilt button does, and the conversation runs it once per proposal.
 */
import { computed, ref, watch } from "vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useRouter } from "vue-router";
import { creditsText } from "@/lib/ask/askCredits";
import { isRollOnlyAdapter, type AskScreenAdapter } from "@/lib/ask/askAdapter";
import { useToast } from "@/composables/useToast";
import { askGenerator, type AskGenerator } from "@edge-shared/agent/askContract";
import type { AskAdapters } from "@/ai/ask/useAskAdapters";
import { askGeneratorPage } from "@/composables/ask/askRecordRoute";
import type { AskItem } from "@/composables/ask/useAskConversation";
import { isWaitingForWords, rollWaitsOnLoad } from "@/composables/ask/askItems";
import { IconDice } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AiOffNotice from "@/components/common/feedback/AiOffNotice.vue";
import AskConceptBox from "@/components/ask/AskConceptBox.vue";
import AskForm from "@/components/ask/AskForm.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";

const { item, adapters, aiOff = false } = defineProps<{
  item: Extract<AskItem, { kind: "proposal" }>;
  adapters: AskAdapters;
  /** The campaign is short of Everything: a priced quote says so through its own gate, a screen card here. */
  aiOff?: boolean;
}>();
const emit = defineEmits<{
  confirm: [];
  cancel: [];
  adjust: [inputs: Record<string, unknown>];
  concept: [text: string];
  roll: [];
  "write-with-ai": [];
  decide: [key: string, on: boolean];
  credits: [needed: number];
  upgrade: [];
}>();

const router = useRouter();
const toast = useToast();
async function openScreen(to: AskScreenAdapter) {
  try {
    await router.push(await to.route(item.proposal));
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}
const adjusting = ref(false);
const isMobile = useIsMobile();

const generator = computed(() => askGenerator(item.proposal.generator));
const adapter = computed(() => adapters.adapterFor(item.proposal.generator));
const screen = computed(() => adapters.screenFor(item.proposal.generator));
const pageRoute = computed(() => askGeneratorPage(item.proposal.generator));
// Re-read whenever the proposal's inputs change: Adjust re-quotes by being the thing this reads.
const quote = computed(() => adapter.value?.quote(item.proposal, item.choices) ?? null);

/** The concept box, for a card a button opened and a generator that describes one. */
const conceptField = computed(() => (item.origin === "button" && !aiOff ? generator.value?.concept ?? null : null));
/** The card has the route that asks no model. */
const canRoll = computed(() => adapter.value?.roll !== undefined);
/** The card has a route that asks a model (a gilt button): a roll-only card (Tavern, Hoard...) has none, so it shows no price either. */
const canAsk = computed(() => adapter.value !== undefined && !isRollOnlyAdapter(adapter.value));
/** A gate says no to the AI route: its reason replaces the gilt button. Never short of Everything, where there is no such button. */
const blocked = computed(() => !aiOff && quote.value?.block != null && !waitingForWords.value);
/** A required concept still empty: the gilt button is disabled, and says nothing more than the empty box does. */
const waitingForWords = computed(() => isWaitingForWords(item, quote.value));
/** The lists the quote reads (places, people, ties) have not arrived: Roll would drop what they resolve. */
const rollWaiting = computed(() => rollWaitsOnLoad(quote.value));
/** What the quote says; a card a button opened drops the line that only repeats the concept box above it. */
const ledgerLines = computed(() =>
  (quote.value?.lines ?? []).filter((l) => {
    if (item.origin === "button" && l.repeatsConcept) return false;
    // Short of Everything: no price, no line restating the concept or an AI-only input; the DM's yes or no on a tie stays.
    return !aiOff || (l.credits === null && l.repeatsConcept !== true && l.aiOnly !== true);
  }),
);
/** The AI route's card, as it would stand if pressed: its generator and the inputs this card hands it. */
const aiHandOff = computed(() => {
  const found = adapter.value;
  const route = found !== undefined && isRollOnlyAdapter(found) ? found.aiRoute : undefined;
  if (route === undefined) return null;
  return { route, proposal: { ...item.proposal, generator: route.generator, inputs: route.handOff(item.proposal).inputs } };
});
// The target card's adapter is read for its price: ask for it once the second route is on offer (a plain read finds nothing until it is loaded).
watch(
  () => (aiOff || aiHandOff.value === null ? null : aiHandOff.value.route.generator),
  (generator) => {
    if (generator !== null && adapters.adapterFor(generator) === undefined) void adapters.loadAdapter(generator);
  },
  { immediate: true },
);
/** "Write it with AI · N credits": drawn only at Everything, once the target's own price is known. */
const writeWithAiText = computed(() => {
  const handed = aiHandOff.value;
  if (aiOff || handed === null) return null;
  const target = adapters.adapterFor(handed.route.generator);
  if (target === undefined) return null;
  const priced = target.quote(handed.proposal, item.choices);
  // Drawn whatever the target's block says (words missing, credits short): pressing it opens that card, which says why it cannot run yet. Only an unknown price hides it.
  if (priced.total === null) return null;
  return `Write it with AI · ${creditsText(priced.total)}`;
});
/** On a phone the total and the button stay at the foot of the sheet while the form scrolls. */
const pinned = computed(() => isMobile.value && item.origin === "button");

const working = computed(() => item.state === "running");
/** The provider, and so the price, is not known yet: the button waits and never guesses. */
const waitingForPrice = computed(() => quote.value !== null && quote.value.total === null);
const totalText = computed(() => {
  if (quote.value === null) return "";
  return quote.value.total === null ? "…" : creditsText(quote.value.total);
});
/** The gilt button: drawn only inside the branch where the generator is known. A generator that can also be rolled says "Write it with AI". */
function buttonText(known: AskGenerator): string {
  const action = canRoll.value ? "Write it with AI" : known.action;
  if (quote.value === null || quote.value.total === null) return action;
  return `${action} · ${creditsText(quote.value.total)}`;
}
</script>
