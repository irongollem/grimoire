<template>
  <div class="relative w-full">
    <textarea
      ref="textareaRef"
      :value="model"
      :rows="rows"
      :placeholder="placeholder"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :data-hand="hand ? 'text' : undefined"
      :class="['w-full', inputClass]"
      @input="onInput"
      @keydown="onKeydown"
      @blur="onBlur"
    />

    <!-- Mention dropdown — teleported to body with fixed positioning so it is
         never clipped by an ancestor's overflow (e.g. the Chronicler modal). -->
    <Teleport to="body">
    <div
      v-if="dropdownVisible"
      :style="dropdownStyle"
      data-slip class="z-9999 min-w-50 max-w-75 bg-card border border-border rounded-lg shadow-lg overflow-hidden flex flex-col"
    >
      <button
        v-for="(item, idx) in filteredItems"
        :key="item.id"
        type="button"
        class="flex items-center gap-2 px-3 py-[0.45rem] text-caption text-foreground text-left w-full bg-transparent border-none cursor-pointer transition-colors hover:bg-muted"
        :class="idx === selectedIndex ? 'bg-muted' : ''"
        @mousedown.prevent="selectItem(item)"
        @mouseenter="selectedIndex = idx"
      >
        <span
          v-if="item.entityType"
          class="text-label font-bold px-[0.35rem] py-[0.1rem] rounded-full border shrink-0"
          :class="BADGE_CLASSES[item.entityType]"
        >
          {{ ENTITY_LABELS[item.entityType] }}
        </span>
        {{ item.label }}
      </button>
    </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import { ref, computed } from "vue";
import { mentionToken } from "@/lib/mentionToken";
import type { EntityMentionItem } from "@/lib/tiptap/EntityMention";
import type { EntityType } from "@/lib/tiptap/nodeViewTypes";

type MentionOption = Pick<EntityMentionItem, "id" | "label"> & { entityType?: EntityType };

const ENTITY_LABELS: Record<EntityType, string> = {
  player:   "PC",
  npc:      "NPC",
  monster:  "MON",
  location: "LOC",
  party:    "PARTY",
  faction:  "FAC",
  species:  "SPE",
};

const BADGE_CLASSES: Record<EntityType, string> = {
  player:   "text-ink-info border-tone-info/40 bg-tone-info/10",
  npc:      "text-ink-arcane border-tone-arcane/40 bg-tone-arcane/10",
  monster:  "text-destructive border-tone-danger/40 bg-tone-danger/10",
  location: "text-ink-success border-tone-success/40 bg-tone-success/10",
  party:    "text-ink-caution border-tone-caution/40 bg-tone-caution/10",
  faction:  "text-ink-info border-tone-info/40 bg-tone-info/10",
  species:  "text-ink-success border-tone-success/40 bg-tone-success/10",
};

const model = defineModel<string>({ required: true });
const {
  items = [],
  rows = 4,
  placeholder = "",
  disabled = false,
  hand = false,
  ariaLabel = undefined,
  inputClass = "field-input resize-none text-sm",
} = defineProps<{
  items?: readonly MentionOption[];
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  /** Set the typed text in the DM's hand (Vellum's `data-hand="text"`). */
  hand?: boolean;
  ariaLabel?: string;
  inputClass?: string;
}>();

const emit = defineEmits<{ "item-selected": [selection: { item: MentionOption; token: string; value: string }] }>();

const textareaRef  = ref<HTMLTextAreaElement | null>(null);
const mentionQuery = ref<string | null>(null);  // null = no active mention
const mentionStart = ref(0);                     // index of the @ char in value
const selectedIndex = ref(0);

/** Walk back from `cursor` to find an active @word; null if none. */
function getMentionAt(text: string, cursor: number): { query: string; start: number } | null {
  let i = cursor - 1;
  while (i >= 0 && text[i] !== "@" && text[i] !== " " && text[i] !== "\n") i--;
  if (i < 0 || text[i] !== "@") return null;
  // @ must be at the start or preceded by whitespace
  if (i > 0 && text[i - 1] !== " " && text[i - 1] !== "\n") return null;
  return { query: text.slice(i + 1, cursor), start: i };
}

const filteredItems = computed(() => {
  if (mentionQuery.value === null) return [];
  const q = mentionQuery.value.toLowerCase().replace(/_/g, " ");
  return items
    .filter((item) => item.label.toLowerCase().includes(q))
    .slice(0, 8);
});

const dropdownVisible = computed(
  () => mentionQuery.value !== null && filteredItems.value.length > 0,
);

// Fixed-position style for the teleported dropdown, derived from the textarea's
// viewport rect. Opens upward when there's more room above than below.
const dropdownStyle = ref<Record<string, string>>({});

function positionDropdown() {
  const ta = textareaRef.value;
  if (!ta) return;
  const rect = ta.getBoundingClientRect();
  // The visual viewport: a phone's keyboard covers the bottom of the layout one.
  const spaceBelow = (window.visualViewport?.height ?? window.innerHeight) - rect.bottom;
  const openUp = spaceBelow < 260 && rect.top > spaceBelow;
  dropdownStyle.value = openUp
    ? { position: "fixed", left: `${rect.left}px`, bottom: `${window.innerHeight - rect.top + 4}px` }
    : { position: "fixed", left: `${rect.left}px`, top: `${rect.bottom + 4}px` };
}

// The list is fixed to the screen, so it follows the field when the page moves
// under it, as it does when a phone's keyboard opens.
function follow() {
  if (mentionQuery.value !== null) positionDropdown();
}
useEventListener(window, "scroll", follow, { capture: true, passive: true });
useEventListener(window.visualViewport, "resize", follow);

function onInput(e: Event) {
  const ta = e.target as HTMLTextAreaElement;
  model.value = ta.value;
  const result = getMentionAt(ta.value, ta.selectionStart);
  if (result) {
    mentionQuery.value  = result.query;
    mentionStart.value  = result.start;
    selectedIndex.value = 0;
    positionDropdown();
  } else {
    mentionQuery.value = null;
  }
}

function onKeydown(e: KeyboardEvent) {
  if (!dropdownVisible.value) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    selectedIndex.value = (selectedIndex.value + 1) % filteredItems.value.length;
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    selectedIndex.value =
      (selectedIndex.value - 1 + filteredItems.value.length) % filteredItems.value.length;
  } else if (e.key === "Enter" || e.key === "Tab") {
    e.preventDefault();
    selectItem(filteredItems.value[selectedIndex.value]);
  } else if (e.key === "Escape") {
    mentionQuery.value = null;
  }
}

function onBlur() {
  // Delay so mousedown on a dropdown item fires first
  setTimeout(() => { mentionQuery.value = null; }, 150);
}

function selectItem(item: MentionOption) {
  const ta = textareaRef.value;
  if (!ta) return;
  const token = mentionToken(item.label);
  const inserted  = `${token} `;
  const before    = ta.value.slice(0, mentionStart.value);
  const after     = ta.value.slice(ta.selectionStart);
  const newValue  = before + inserted + after;
  model.value = newValue;
  emit("item-selected", { item, token, value: newValue });
  mentionQuery.value = null;
  // Restore focus and place cursor after the inserted text
  ta.value = newValue;
  const pos = mentionStart.value + inserted.length;
  ta.setSelectionRange(pos, pos);
  ta.focus();
}
</script>
