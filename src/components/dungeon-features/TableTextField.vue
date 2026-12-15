<template>
  <div class="relative min-w-0">
    <div
      ref="field"
      contenteditable="true"
      role="textbox"
      aria-multiline="false"
      :aria-label="ariaLabel"
      :aria-expanded="open"
      :aria-controls="open ? listId : undefined"
      :class="cn(fieldVariants({ tone: 'filled', size: 'body-xs', control: 'input' }), 'w-full min-h-7.5 whitespace-pre-wrap break-words')"
      @input="onInput"
      @beforeinput="onBeforeInput"
      @keydown="onKeydown"
      @paste.prevent="onPaste"
      @copy="onCopy"
      @cut="onCut"
      @drop.prevent
      @blur="onBlur"
    />
    <span
      v-if="!model"
      aria-hidden="true"
      class="pointer-events-none absolute left-2 top-1 text-body text-muted-foreground"
    >{{ placeholder }}</span>

    <!-- Teleported and fixed, as MentionTextarea's is, so no overflow clips it. -->
    <Teleport to="body">
      <div
        v-if="open"
        :id="listId"
        role="listbox"
        aria-label="Tables"
        data-slip
        :style="listStyle"
        class="z-9999 flex max-h-60 min-w-50 max-w-75 flex-col overflow-y-auto rounded-lg border border-border bg-card shadow-lg"
      >
        <AppButton
          v-for="(option, index) in matches"
          :key="option.id"
          variant="menu"
          size="body"
          role="option"
          :aria-selected="index === highlighted"
          class="shrink-0 justify-between rounded-none"
          :class="index === highlighted ? 'bg-muted' : ''"
          @mousedown.prevent
          @mouseenter="highlighted = index"
          @click="pick(option.id)"
        >
          <span class="min-w-0 truncate">{{ option.name }}</span>
          <span v-if="option.book" class="shrink-0 text-label text-muted-foreground">{{ option.book }}</span>
        </AppButton>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
/**
 * A one-line field whose text can name other tables (#1449): "@" offers them,
 * each is drawn as a chip, and the model stays the token string the engine
 * rolls. The DOM is rebuilt only when the model is not what was typed here, so
 * the caret survives every keystroke.
 */
import { useEventListener } from "@vueuse/core";
import { computed, onMounted, ref, useId, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { fieldVariants } from "@/components/common/controls/fieldVariants";
import { labelSegments, tableRefsOf } from "@/lib/rollTables/refs";
import { CARET_HOLD, chipClass, chipText, mentionAt, serialiseField, type TableRefContext } from "@/lib/rollTables/tableField";
import { cn } from "@/lib/utils";

const model = defineModel<string>({ required: true });
const { tables, placeholder = "", ariaLabel = "Entry" } = defineProps<{
  tables: TableRefContext;
  placeholder?: string;
  ariaLabel?: string;
}>();

const field = useTemplateRef<HTMLDivElement>("field");
const listId = useId();

/** The model as this field's DOM last said it. */
let shown = "";

function chip(id: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.setAttribute("contenteditable", "false");
  span.setAttribute("data-table-id", id);
  paint(span);
  return span;
}

function paint(span: Element) {
  const id = span.getAttribute("data-table-id");
  if (id === null) return;
  span.textContent = chipText(tables.nameOf(id));
  span.className = chipClass(id === tables.selfId);
}

function render(value: string) {
  const segments = labelSegments(value);
  const nodes: Node[] = segments.map((s) => (s.kind === "text" ? document.createTextNode(s.text) : chip(s.id)));
  if (segments[0]?.kind === "table") nodes.unshift(document.createTextNode(CARET_HOLD));
  if (segments.at(-1)?.kind === "table") nodes.push(document.createTextNode(CARET_HOLD));
  field.value?.replaceChildren(...nodes);
  shown = value;
}

onMounted(() => render(model.value));
watch(model, (value) => {
  if (value !== shown) render(value);
});
// A renamed or late-arriving table repaints its chips in place.
watch(
  () => [tables.selfId, ...tableRefsOf(model.value).map((id) => tables.nameOf(id))].join("\n"),
  () => field.value?.querySelectorAll("[data-table-id]").forEach(paint),
  { flush: "post" },
);

function emitTyped() {
  if (!field.value) return;
  shown = serialiseField(field.value);
  model.value = shown;
}

// ── The "@" list ───────────────────────────────────────────────────────────
const mention = ref<{ node: Text; start: number; end: number; query: string } | null>(null);
const highlighted = ref(0);
const listStyle = ref<Record<string, string>>({});

const matches = computed(() => {
  if (!mention.value) return [];
  const query = mention.value.query.toLowerCase();
  return tables.options.filter((t) => t.name.toLowerCase().includes(query));
});
const open = computed(() => matches.value.length > 0);

function readMention() {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (!selection || !(node instanceof Text) || !field.value?.contains(node)) {
    mention.value = null;
    return;
  }
  const end = selection.anchorOffset;
  const found = mentionAt(node.data.slice(0, end));
  mention.value = found ? { node, end, ...found } : null;
  highlighted.value = 0;
  if (found) place();
}

function place() {
  const rect = field.value?.getBoundingClientRect();
  if (!rect) return;
  // The visual viewport: a phone's keyboard covers the bottom of the layout one.
  const height = window.visualViewport?.height ?? window.innerHeight;
  const below = height - rect.bottom;
  const left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 308))}px`;
  listStyle.value = below < 260 && rect.top > below
    ? { position: "fixed", left, bottom: `${window.innerHeight - rect.top + 4}px` }
    : { position: "fixed", left, top: `${rect.bottom + 4}px` };
}

// The list is fixed to the screen, so it follows the field when the page moves
// under it, as it does when a phone's keyboard opens.
function follow() {
  if (mention.value) place();
}
useEventListener(window, "scroll", follow, { capture: true, passive: true });
useEventListener(window.visualViewport, "resize", follow);

function onInput() {
  emitTyped();
  readMention();
}

function caretAt(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function pick(id: string) {
  const at = mention.value;
  if (!at) return;
  const rest = at.node.data.slice(at.end);
  const after = document.createTextNode(/^\s/.test(rest) ? rest : ` ${rest}`);
  at.node.data = at.node.data.slice(0, at.start);
  at.node.after(chip(id), after);
  field.value?.focus();
  caretAt(after, 1);
  mention.value = null;
  emitTyped();
}

/** The chip right behind the caret, if nothing but caret holds lies between. */
function chipBeforeCaret(): Element | null {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (!selection || !selection.isCollapsed || !node || !field.value?.contains(node)) return null;
  const empty = (n: Node | null) => n instanceof Text && n.data.replaceAll(CARET_HOLD, "") === "";
  let previous: Node | null;
  if (node instanceof Text) {
    if (node.data.slice(0, selection.anchorOffset).replaceAll(CARET_HOLD, "") !== "") return null;
    previous = node.previousSibling;
  } else {
    previous = node.childNodes[selection.anchorOffset - 1] ?? null;
  }
  while (previous && empty(previous)) previous = previous.previousSibling;
  return previous instanceof Element && previous.hasAttribute("data-table-id") ? previous : null;
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (open.value) {
    const count = matches.value.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      highlighted.value = (highlighted.value + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      pick(matches.value[highlighted.value].id);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      mention.value = null;
      return;
    }
  }
  if (event.key === "Enter") {
    event.preventDefault();
  } else if (event.key === "Backspace") {
    const behind = chipBeforeCaret();
    if (!behind) return;
    event.preventDefault();
    behind.remove();
    emitTyped();
  }
}

/** One line of plain text: no new paragraphs (a phone's Enter arrives here) and no bold or italics. */
function onBeforeInput(event: Event) {
  const type = (event as InputEvent).inputType;
  if (type === "insertParagraph" || type === "insertLineBreak" || type?.startsWith("format")) event.preventDefault();
}

// A chip leaves the field as its token: copied as drawn it would come back as the
// words "@Name", which roll nothing and which the players would read.
function onCopy(event: ClipboardEvent): Range | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || !event.clipboardData) return null;
  const range = selection.getRangeAt(0);
  if (!field.value?.contains(range.commonAncestorContainer)) return null;
  event.preventDefault();
  event.clipboardData.setData("text/plain", serialiseField(range.cloneContents()));
  return range;
}

function onCut(event: ClipboardEvent) {
  const range = onCopy(event);
  if (!range) return;
  range.deleteContents();
  emitTyped();
}

function onPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData("text/plain").replace(/[\r\n]+/g, " ");
  const selection = window.getSelection();
  if (!text || !selection?.rangeCount || !field.value) return;
  const range = selection.getRangeAt(0);
  if (!field.value.contains(range.startContainer)) return;
  range.deleteContents();
  const nodes: Node[] = labelSegments(text).map((s) => (s.kind === "text" ? document.createTextNode(s.text) : chip(s.id)));
  if (!(nodes.at(-1) instanceof Text)) nodes.push(document.createTextNode(CARET_HOLD));
  const last = nodes.at(-1) as Text;
  const fragment = document.createDocumentFragment();
  fragment.append(...nodes);
  range.insertNode(fragment);
  caretAt(last, last.length);
  emitTyped();
}

function onBlur() {
  mention.value = null;
}
</script>
