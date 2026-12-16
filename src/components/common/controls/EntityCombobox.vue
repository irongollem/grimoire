<template>
  <div class="relative min-w-0 flex-1" ref="rootEl">
    <div class="relative">
      <input
        v-no-pwm
        ref="inputEl"
        data-field="combobox"
        data-field-size="body"
        data-field-tone="card"
        v-model="query"
        type="text"
        :placeholder="shownLabel || placeholder"
        :class="cn(
          fieldVariants({ tone: 'card', size: 'body', control: 'input' }),
          // pr-14 clears the overlaid clear button and chevron; w-full is the
          // layout the caller asks for. Everything else is the shared recipe.
          'w-full pr-14',
          shownLabel && !query ? 'placeholder:text-foreground' : '',
        )"
        @focus="onFocus"
        @click="onFocus"
        @input="onInput"
        @blur="onBlur"
        @keydown.escape="onEscape"
        @keydown.enter.prevent="selectFirst"
        @keydown.arrow-down.prevent="open = true"
      />
      <button
        v-if="selectedId"
        type="button"
        class="absolute right-7 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors text-base leading-none px-0.5"
        @mousedown.prevent="clear"
      >×</button>
      <IconChevronDown class="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
    </div>

    <Teleport to="body">
      <ul
        v-if="open && (filtered.length || hasFooter)"
        data-slip
        :style="dropdownStyle"
        :class="[
          'fixed z-9999 overflow-y-auto rounded-md border border-border bg-card shadow-lg',
          DROPDOWN_HEIGHTS[dropdownHeight].class,
        ]"
      >
        <li
          v-for="opt in filtered"
          :key="opt.id"
          class="px-3 py-1.5 text-body text-foreground hover:bg-muted/60 transition-colors cursor-pointer flex items-center gap-2"
          @mousedown.prevent="select(opt)"
        >
          <slot name="option" :opt="opt">{{ opt.name }}</slot>
        </li>
        <!-- Caller actions (e.g. "Create X") ride in the list so they open, flip and
             close with it; the caller's controls use @mousedown.prevent like options do,
             so the input's blur timer never closes the list under the click. -->
        <li v-if="hasFooter" class="border-t border-border first:border-t-0 list-none">
          <slot name="footer" :query="query.trim()" :close="close" />
        </li>
      </ul>
      <div
        v-else-if="open && query && !filtered.length && !emptyInline"
        data-slip
        :style="dropdownStyle"
        class="fixed z-9999 rounded-md border border-border bg-card shadow-lg px-3 py-2"
      >
        <span class="text-caption text-muted-foreground italic">No matches</span>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts" generic="T extends { id: string; name: string; match_text?: string }">
import { ref, computed, watch, nextTick, onUnmounted, useSlots } from "vue";
import { cn } from "@/lib/utils";
import { fieldVariants } from "./fieldVariants";
import { IconChevronDown } from '@/lib/icons';

const selectedId = defineModel<string>({ required: true });
const { options, placeholder = "Search…", dropdownHeight = "sm", selectedLabel: labelHint = null, matchText, keepQuery = false, emptyInline = false } = defineProps<{
  options: T[];
  placeholder?: string;
  /**
   * The closed field's text for the selected id when `options` does not hold it
   * yet. A caller that loads its list only once the dropdown opens resolves the
   * one selected name from a single-row read and passes it here; once `options`
   * contains the id, the option's own name wins, so existing callers are
   * untouched.
   */
  selectedLabel?: string | null;
  /**
   * How tall the dropdown may grow.
   *
   * `sm` (the default, and what every existing call site gets) suits picking a
   * thing you can already name — an NPC, an item — where you type three
   * letters and hit it. `lg` is for the case where the reader does not know
   * what is in the list and is *browsing*: the dashboard shelf offers 20-odd
   * widgets whose options are three lines each, and at `sm` you can see two of
   * them at a time.
   */
  dropdownHeight?: keyof typeof DROPDOWN_HEIGHTS;
  /**
   * What a typed query is matched against, when it is more than the name: the
   * container add field also finds an item by its subtype or a tag ("potion",
   * "ammunition"). Lower-cased here; when omitted, the option's own
   * `match_text`, else its name.
   */
  matchText?: (opt: T) => string;
  /** The typed text stays in the field when the list closes, for a caller that acts on a search that found nothing. Typing then drops the pick. */
  keepQuery?: boolean;
  /** The caller says for itself that nothing matched, so the "No matches" popup stays away. */
  emptyInline?: boolean;
}>();

/**
 * The class and the pixel figure must agree: `updatePosition` compares the
 * space below the input against this number to decide whether to open upward,
 * and a dropdown that is taller than the number thinks it fits when it does
 * not. They live in one map so they cannot drift — which they could when the
 * height was a bare class and a bare `const` twenty lines apart.
 */
const DROPDOWN_HEIGHTS = {
  sm: { class: "max-h-52", px: 212 },
  lg: { class: "max-h-96", px: 396 },
} as const;

const emit = defineEmits<{
  /** The dropdown opened (every time), so a caller can start loading `options`. */
  open: [];
}>();

const slots = useSlots();
// A footer is the caller's actions below the options (#1114). It only shows once
// something is typed, so an empty query lists the catalogue without a stray row.
const hasFooter = computed(() => !!slots.footer && query.value.trim().length > 0);

const inputEl = ref<HTMLInputElement | null>(null);
/** What is typed in the field; `v-model:query` for a caller that reads it. */
const query = defineModel<string>("query", { default: "" });
const open    = ref(false);
const dropdownStyle = ref<Record<string, string>>({});

const shownLabel = computed(() => {
  if (!selectedId.value) return "";
  const found = options.find(o => o.id === selectedId.value)?.name;
  return found ?? labelHint ?? "";
});

const filtered = computed(() => {
  const q = query.value.toLowerCase().trim();
  if (!q) return options.slice(0, 50);
  const text = matchText ?? ((o: T) => o.match_text ?? o.name);
  const found = options.filter(o => text(o).toLowerCase().includes(q));
  // A name that says it comes before one that only comes on it: "longsword" is the sword first, then everything made from one.
  const named = found.filter(o => o.name.toLowerCase().includes(q));
  return [...named, ...found.filter(o => !named.includes(o))].slice(0, 50);
});



function updatePosition() {
  const el = inputEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const maxHeight = DROPDOWN_HEIGHTS[dropdownHeight].px;
  const openUpward = spaceBelow < maxHeight && rect.top > spaceBelow;
  dropdownStyle.value = openUpward
    ? { bottom: `${window.innerHeight - rect.top + 4}px`, left: `${rect.left}px`, width: `${rect.width}px` }
    : { top: `${rect.bottom + 4}px`,                      left: `${rect.left}px`, width: `${rect.width}px` };
}

function onInput() {
  open.value = true;
  // A kept search stays in the field, so an earlier pick would sit unseen behind the new words.
  if (keepQuery && selectedId.value) selectedId.value = "";
}

function onFocus() {
  open.value = true;
  nextTick(updatePosition);
}

onUnmounted(() => window.removeEventListener("scroll", updatePosition, true));

function select(opt: T) {
  selectedId.value = opt.id;
  query.value = "";
  open.value  = false;
}

function selectFirst() {
  // Closed, Enter has nothing to choose from: it would replace the pick already made with the first option.
  if (open.value && filtered.value.length) select(filtered.value[0]);
}

/** Escape puts away the open list only; a dialog around the field takes the next press. */
function onEscape(event: KeyboardEvent) {
  // Open with no options and nothing typed renders no popup, so Escape belongs to whatever is around the field.
  if (!open.value || !(filtered.value.length || query.value)) return;
  event.stopPropagation();
  event.preventDefault();
  close();
}

function clear() {
  selectedId.value = "";
  query.value = "";
}

function close() {
  open.value = false;
  if (!keepQuery) query.value = "";
}

// Use blur + timeout — lets mousedown on dropdown items fire first
function onBlur() {
  setTimeout(close, 150);
}

watch(open, (val) => {
  if (val) {
    emit("open");
    nextTick(updatePosition);
    window.addEventListener("scroll", updatePosition, true);
  } else {
    window.removeEventListener("scroll", updatePosition, true);
  }
});

watch(selectedId, (val) => {
  // With `keepQuery` the pick is dropped by typing, and those words must stay.
  if (!val && !keepQuery) query.value = "";
});
</script>
