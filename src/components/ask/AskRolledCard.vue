<template>
  <p v-if="item.phase === 'discarded'" class="text-caption text-muted-foreground" data-testid="ask-rolled-discarded">{{ item.handedOff ? "Handed to the AI card. Nothing was saved." : auth.isPlayer ? "Discarded." : "Discarded. Nothing was saved." }}</p>

  <section
    v-else-if="item.phase !== 'saved'"
    class="flex flex-col gap-2.5 border border-border bg-card px-3 py-2.5"
    :aria-label="auth.isPlayer ? `${title}, rolled` : `${title}, rolled, not saved yet`"
    data-testid="ask-rolled"
  >
    <!-- The tables the roll needs are not on for this campaign: say so, and the way to switch them on. -->
    <template v-if="item.phase === 'needs-book' && item.needsBook">
      <div class="flex flex-col items-start gap-2" data-testid="ask-rolled-needs-book">
        <p class="text-body text-foreground">{{ auth.isPlayer ? `Your DM hasn't switched on ${item.needsBook.title}.` : `${item.needsBook.title} isn't switched on for this campaign.` }}</p>
        <p v-if="item.switchFailed" role="alert" class="text-caption text-destructive" data-testid="ask-rolled-switch-failed">It could not be switched on. Try again.</p>
        <div class="flex flex-wrap items-center gap-2">
          <AppButton
            v-if="auth.isDM"
            variant="primary"
            size="sm"
            :class="{ 'min-h-11': isMobile }"
            :label="item.switching ? 'Switching on…' : 'Switch it on'"
            :loading="item.switching"
            data-testid="ask-rolled-switch-on"
            @click="emit('press', { type: 'switch-on' })"
          />
          <AppButton variant="ghost" size="sm" :class="{ 'min-h-11': isMobile }" :disabled="item.switching" label="Discard" data-testid="ask-rolled-discard" @click="emit('press', { type: 'discard' })" />
        </div>
      </div>
    </template>

    <ListSkeleton v-else-if="item.phase === 'rolling'" variant="rows" :count="4" :columns="1" />

    <template v-else>
      <p class="text-eyebrow uppercase text-muted-foreground">{{ auth.isPlayer ? "Rolled" : "Rolled · not saved yet" }}</p>
      <h3 class="min-w-0 break-words text-heading-sm font-bold leading-tight text-foreground" data-testid="ask-rolled-title">{{ title }}</h3>

      <ul ref="rows" class="flex flex-col" data-testid="ask-rolled-rows">
        <li
          v-for="part in item.parts"
          :key="part.key"
          class="grid items-start gap-x-2 gap-y-0.5 border-t border-border/60 py-1.5"
          :class="isMobile ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[5.5rem_minmax(0,1fr)_auto]'"
          :data-testid="`ask-rolled-row-${part.key}`"
        >
          <span class="pt-0.5 text-eyebrow uppercase text-muted-foreground" :class="{ 'col-span-2': isMobile }">{{ part.label }}</span>
          <div class="flex min-w-0 flex-col gap-0.5">
            <AppInput
              v-if="editing === part.key"
              :model-value="part.value"
              wrap
              size="sm"
              :aria-label="`${part.label} value`"
              data-editing
              data-testid="ask-rolled-input"
              @update:model-value="(value) => emit('press', { type: 'edit', key: part.key, value: String(value ?? '') })"
              @blur="editing = null"
              @keydown.enter="editing = null"
            />
            <button
              v-else
              type="button"
              class="min-w-0 break-words text-left text-body text-foreground decoration-dotted underline-offset-2 hover:underline"
              :class="{ 'min-h-11': isMobile, italic: part.value.trim() === '' }"
              :aria-label="`Edit ${part.label}`"
              :disabled="busy"
              data-testid="ask-rolled-value"
              @click="edit(part.key)"
            >{{ part.value.trim() === "" ? (part.rollable ? "Empty" : "Not set") : part.value }}</button>
            <p v-if="part.source" class="text-caption text-muted-foreground" data-testid="ask-rolled-source">{{ part.source }}</p>
            <AppButton v-if="part.link" variant="link" size="inline" class="self-start" :label="part.link.label" :to="part.link.to" data-testid="ask-rolled-link" />
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <AppButton
              v-if="part.rollable"
              variant="outline"
              size="icon-sm"
              :icon="IconDice"
              :class="{ 'min-h-11 min-w-11': isMobile }"
              :aria-label="`Reroll ${part.label}`"
              :disabled="busy"
              data-testid="ask-rolled-die"
              @click="emit('press', { type: 'reroll', key: part.key })"
            />
            <AppButton
              v-if="part.rollable || part.value.trim() !== ''"
              variant="outline"
              size="icon-sm"
              :icon="IconPin"
              :active="part.pinned"
              :aria-pressed="part.pinned"
              :class="{ 'min-h-11 min-w-11': isMobile }"
              :aria-label="`Keep ${part.label}`"
              :disabled="busy"
              data-testid="ask-rolled-pin"
              @click="emit('press', { type: 'pin', key: part.key })"
            />
          </div>
        </li>
      </ul>
      <p class="text-caption text-muted-foreground">Press a value to type over it. A pin keeps a row when you roll again.</p>

      <p v-if="emptyPart" class="text-caption text-ink-caution" role="status" data-testid="ask-rolled-empty">{{ rolledEmptyLine(emptyPart.label) }}</p>
      <p v-if="item.error" class="text-caption text-destructive" role="alert" data-testid="ask-rolled-error">{{ item.error }}</p>

      <!-- A save of unknown outcome offers no Create (a second press could make a duplicate): the list to check, and Discard. -->
      <div v-if="item.phase === 'failed'" class="flex flex-wrap items-center gap-2" data-testid="ask-rolled-unknown">
        <AppButton v-if="item.listRoute" variant="subtle" size="sm" :class="{ 'min-h-11': isMobile }" label="Open the list" :to="item.listRoute" data-testid="ask-rolled-list" />
        <AppButton variant="ghost" size="sm" :class="{ 'min-h-11': isMobile }" label="Discard" data-testid="ask-rolled-discard" @click="emit('press', { type: 'discard' })" />
      </div>
      <template v-else>
        <div class="flex flex-wrap items-center gap-2" data-testid="ask-rolled-foot">
          <AppButton
            v-if="item.createLabel"
            variant="primary"
            size="sm"
            :class="{ 'min-h-11': isMobile }"
            :loading="item.phase === 'saving'"
            :disabled="busy || emptyPart !== undefined"
            :label="item.phase === 'saving' ? 'Saving…' : item.createLabel"
            data-testid="ask-rolled-create"
            @click="emit('press', { type: 'create' })"
          />
          <AppButton
            variant="outline"
            size="sm"
            :icon="IconDice"
            :class="{ 'min-h-11': isMobile }"
            :disabled="busy || loose === 0"
            :label="loose > 0 ? `Roll again · ${loose} ${loose === 1 ? 'row' : 'rows'}` : 'Roll again'"
            data-testid="ask-rolled-again"
            @click="emit('press', { type: 'again' })"
          />
          <AppButton variant="ghost" size="sm" :class="{ 'min-h-11': isMobile }" :disabled="busy" label="Discard" data-testid="ask-rolled-discard" @click="emit('press', { type: 'discard' })" />
        </div>

        <!-- Copy, Pin to a notice board: each runs once and says what it did; a failure shows under it and may be pressed again. -->
        <div v-for="(action, index) in item.actions" :key="action.label" class="flex flex-col items-start gap-1" :data-testid="`ask-rolled-action-${index}`">
          <AppButton
            variant="outline"
            size="sm"
            :icon="item.doneActions[index] === 'done' ? IconCheck : undefined"
            :class="{ 'min-h-11': isMobile }"
            :loading="item.doneActions[index] === 'running'"
            :disabled="item.phase === 'saving' || item.doneActions[index] === 'running' || item.doneActions[index] === 'done'"
            :label="item.doneActions[index] === 'done' ? action.doneLabel : action.label"
            data-testid="ask-rolled-action"
            @click="emit('press', { type: 'action', index })"
          />
          <p v-if="item.actionErrors[index]" class="text-caption text-destructive" role="alert" data-testid="ask-rolled-action-error">{{ item.actionErrors[index] }}</p>
        </div>

        <!-- What the panel holding the card adds: the player's "Add to backstory", only while such a form is open. -->
        <slot name="actions" />

        <!-- A rumour with several notice boards asks which one (the roller's own Pin is for exactly one board). -->
        <AskRumourPin v-if="item.source.kind === 'only' && item.source.generator === 'rumour'" :text="rumourText" :disabled="busy" />

        <!-- Only where a model may be asked and the card has an AI route with a price: never drawn, never greyed, otherwise. -->
        <AppButton
          v-if="item.canFleshOut && !aiOff && fleshCredits !== null"
          variant="outline"
          size="sm"
          block
          :class="{ 'min-h-11': isMobile }"
          :disabled="busy"
          :label="`Flesh this out with AI · ${creditsText(fleshCredits)}`"
          data-testid="ask-rolled-flesh"
          @click="emit('press', { type: 'flesh' })"
        />
      </template>
    </template>
  </section>
</template>

<script setup lang="ts">
/**
 * A roll held for the DM's yes (#1449 round 4a, design frame 03): "Rolled · not saved yet", the headline, a row per part
 * (label, value, the table it came from, a die that rerolls that row, a pin that keeps it), then Create, Roll again and
 * Discard, the draft's extra buttons and, where a model may be asked, "Flesh this out with AI". Free: no price anywhere
 * but the hand-off's. It holds no state of the roll: the conversation owns the draft, every press here is an emit, and
 * only which value is being typed over lives here. Saved, it is gone: the result card follows it.
 */
import { computed, nextTick, ref } from "vue";
import { IconCheck, IconDice, IconPin } from "@/lib/icons";
import { creditsText } from "@/lib/ask/askCredits";
import { titleFromTemplate } from "@/lib/ask/askRoll";
import { useIsMobile } from "@/composables/useBreakpoint";
import { emptyRequiredPart, rolledEmptyLine, type RolledItem, type RolledPress } from "@/composables/ask/askItems";
import { useAuthStore } from "@/stores/auth";
import AppButton from "@/components/common/controls/AppButton.vue";
import AskRumourPin from "@/components/ask/AskRumourPin.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";

const { item, fleshCredits = null, aiOff = false } = defineProps<{
  item: RolledItem;
  /** What handing the rows to the AI card would cost; null when it has no price (no AI route, or the quote is not known yet). */
  fleshCredits?: number | null;
  /** The campaign is short of Everything: nothing that asks a model is drawn. */
  aiOff?: boolean;
}>();
const emit = defineEmits<{ press: [press: RolledPress] }>();

const isMobile = useIsMobile();
const auth = useAuthStore();

const title = computed(() => (item.titleTemplate ? titleFromTemplate(item.titleTemplate, item.parts) : item.parts.find((p) => p.key === item.titleKey)?.value.trim()) || item.fallbackTitle);
/** A press is under way: nothing else on the card may be pressed. */
const busy = computed(() => item.phase === "saving" || Object.values(item.doneActions).includes("running"));
/** The first row with nothing in it: Create waits for it. */
const emptyPart = computed(() => emptyRequiredPart(item));
/** What Roll again would reroll: the rows not pinned that a die can reach. */
const loose = computed(() => item.parts.filter((p) => !p.pinned && p.rollable).length);

/** The rumour as it stands (typed over or rolled), for the board chooser. */
const rumourText = computed(() => item.parts.find((p) => p.key === "rumour")?.value ?? "");

const rows = ref<HTMLElement | null>(null);
const editing = ref<string | null>(null);
function edit(key: string) {
  editing.value = key;
  void nextTick(() => rows.value?.querySelector<HTMLElement>("[data-editing]")?.focus());
}
</script>
