<template>
  <!-- data-unbounded: a long document outgrows what WebKit will run an SVG
       filter over, so Vellum keeps this a plain card (see vellum.css). -->
  <div
    data-unbounded
    class="rich-editor relative isolate flex flex-col rounded-lg border border-border bg-card overflow-clip"
    :style="{ minHeight: EDITOR_MIN_HEIGHTS[size] }"
  >
    <div
      v-show="toolbar === 'full' || hasFocus"
      :class="[
        'flex items-center gap-0.5 p-1.5 border-b border-border bg-card shrink-0 z-20 rte-toolbar',
        toolbar === 'focus' ? 'flex-nowrap overflow-x-auto rte-toolbar--focus' : 'flex-wrap',
        isSticky && 'sticky top-0 rte-toolbar--sticky',
      ]"
      @mousedown="keepFocus"
    >
      <template v-if="editor">
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('bold')"
          tooltip="Bold"
          @click="editor.chain().focus().toggleBold().run()"
        >
          <strong class="text-xs leading-none">B</strong>
        </AppButton>
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('italic')"
          tooltip="Italic"
          @click="editor.chain().focus().toggleItalic().run()"
        >
          <em class="text-xs leading-none">I</em>
        </AppButton>
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('underline')"
          tooltip="Underline"
          :icon="IconUnderline"
          @click="editor.chain().focus().toggleUnderline().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('highlight')"
          tooltip="Highlight"
          :icon="IconHighlight"
          @click="editor.chain().focus().toggleHighlight().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('link')"
          tooltip="Link"
          :icon="IconLink"
          @click="toggleLink"
        />
        <div class="w-px h-5 bg-border mx-0.5" />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive({ textAlign: 'left' })"
          tooltip="Align left"
          :icon="IconAlignLeft"
          @click="editor.chain().focus().setTextAlign('left').run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive({ textAlign: 'center' })"
          tooltip="Align center"
          :icon="IconAlignCenter"
          @click="editor.chain().focus().setTextAlign('center').run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive({ textAlign: 'right' })"
          tooltip="Align right"
          :icon="IconAlignRight"
          @click="editor.chain().focus().setTextAlign('right').run()"
        />
        <div class="w-px h-5 bg-border mx-0.5" />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('heading', { level: 1 })"
          tooltip="Heading 1"
          @click="editor.chain().focus().toggleHeading({ level: 1 }).run()"
        >
          <span class="text-label font-bold leading-none">H1</span>
        </AppButton>
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('heading', { level: 2 })"
          tooltip="Heading 2"
          @click="editor.chain().focus().toggleHeading({ level: 2 }).run()"
        >
          <span class="text-label font-bold leading-none">H2</span>
        </AppButton>
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('heading', { level: 3 })"
          tooltip="Heading 3"
          @click="editor.chain().focus().toggleHeading({ level: 3 }).run()"
        >
          <span class="text-label font-bold leading-none">H3</span>
        </AppButton>
        <div class="w-px h-5 bg-border mx-0.5" />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('bulletList')"
          tooltip="Bullet list"
          :icon="IconList"
          @click="editor.chain().focus().toggleBulletList().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('orderedList')"
          tooltip="Ordered list"
          :icon="IconListOrdered"
          @click="editor.chain().focus().toggleOrderedList().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('blockquote')"
          tooltip="Blockquote"
          :icon="IconQuote"
          @click="editor.chain().focus().toggleBlockquote().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('taskList')"
          tooltip="Task list"
          :icon="IconListTodo"
          @click="editor.chain().focus().toggleTaskList().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          tooltip="Horizontal rule"
          :icon="IconMinus"
          @click="editor.chain().focus().setHorizontalRule().run()"
        />
        <div class="w-px h-5 bg-border mx-0.5" />
        <!-- Table controls -->
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('table')"
          tooltip="Insert table"
          :icon="IconTable"
          @click="
            editor
              .chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run()
          "
        />
        <template v-if="editor.isActive('table')">
          <AppButton
            variant="ghost"
            fill="muted"
            size="icon-xs"
            tooltip="Add column after"
            :icon="IconInsertColumn"
            @click="editor.chain().focus().addColumnAfter().run()"
          />
          <AppButton
            variant="ghost"
            fill="muted"
            size="icon-xs"
            tooltip="Add row after"
            :icon="IconInsertRow"
            @click="editor.chain().focus().addRowAfter().run()"
          />
          <AppButton
            variant="ghost"
            fill="muted"
            size="icon-xs"
            tooltip="Delete column"
            @click="editor.chain().focus().deleteColumn().run()"
          >
            <span class="text-label font-bold leading-none text-destructive">−C</span>
          </AppButton>
          <AppButton
            variant="ghost"
            fill="muted"
            size="icon-xs"
            tooltip="Delete row"
            @click="editor.chain().focus().deleteRow().run()"
          >
            <span class="text-label font-bold leading-none text-destructive">−R</span>
          </AppButton>
          <AppButton
            variant="ghost"
            fill="muted"
            size="icon-xs"
            tooltip="Delete table"
            @click="editor.chain().focus().deleteTable().run()"
          >
            <template #icon>
              <IconDelete class="h-3.5 w-3.5 text-destructive" />
            </template>
          </AppButton>
        </template>
        <AppButton
          v-if="allowUpload"
          variant="ghost"
          fill="muted"
          size="icon-xs"
          tooltip="Upload image"
          :disabled="uploadingImage"
          @click="insertImage"
        >
          <template #icon>
            <IconImage class="h-3.5 w-3.5" :class="uploadingImage ? 'animate-pulse' : ''" />
          </template>
        </AppButton>
        <!-- Image size presets — only shown when an image node is selected -->
        <template v-if="editor.isActive('image')">
          <div class="w-px h-5 bg-border mx-0.5" />
          <AppButton
            v-for="preset in IMG_SIZE_PRESETS"
            :key="preset.value"
            variant="ghost"
            fill="muted"
            size="icon-xs"
            :active="editor.getAttributes('image').width === preset.value"
            :tooltip="`Image width: ${preset.label}`"
            @click="editor.chain().focus().updateAttributes('image', { width: preset.value }).run()"
          >
            <span class="text-label font-bold leading-none">{{ preset.label }}</span>
          </AppButton>
        </template>
        <div class="w-px h-5 bg-border mx-0.5" />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          tooltip="Undo"
          :icon="IconUndo"
          :disabled="!editor.can().undo()"
          @click="editor.chain().focus().undo().run()"
        />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          tooltip="Redo"
          :icon="IconRedo"
          :disabled="!editor.can().redo()"
          @click="editor.chain().focus().redo().run()"
        />
        <div class="w-px h-5 bg-border mx-0.5" />
        <AppButton
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('columns')"
          tooltip="Wrap selection in two columns (click again to remove)"
          :icon="IconColumns"
          @click="editor.chain().focus().toggleColumns().run()"
        />
        <AppButton
          v-if="allowSecrets || allowLensPairs"
          variant="ghost"
          fill="muted"
          size="icon-xs"
          tooltip="Lens pair: a Bright reading for a child and a Deep one for an adult (players see only Bright)"
          :icon="IconLensPair"
          :disabled="editor.isActive('lensPair')"
          @click="editor.chain().focus().insertLensPair().run()"
        />
        <AppButton
          v-if="allowSecrets"
          variant="ghost"
          fill="muted"
          size="icon-xs"
          :active="editor.isActive('secretBlock')"
          tooltip="DM only: players never receive this passage (click again to remove)"
          :icon="IconSecret"
          @click="editor.chain().focus().toggleSecretBlock().run()"
        />
        <!-- Calendar event ref — only when allowCalendarEvents is enabled -->
        <template v-if="allowCalendarEvents">
          <div class="w-px h-5 bg-border mx-0.5" />
          <AppButton
            variant="ghost"
            fill="muted"
            size="icon-xs"
            tooltip="Insert calendar event reference"
            :icon="IconCalendarDays"
            @click="emit('insert-calendar-event')"
          />
        </template>
      </template>
      <slot name="toolbar-end" />
    </div>

    <!-- Content area -->
    <div
      ref="contentAreaRef"
      :class="['p-3 lg:flex-1 lg:overflow-auto lg:min-h-0 cursor-text', isSticky && 'rte-content-area--sticky']"
      @click="onContentAreaClick"
    >
      <EditorContent
        :editor="editor"
        :class="['rte-content h-full', twoColumn ? 'rte-two-col' : '']"
      />
    </div>

    <!-- Hidden file input for image upload -->
    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      class="hidden"
      @change="onFileSelected"
    />

    <!-- AI Enhance: rewrite the selection, on credits (#992) -->
    <TextEnhanceBubble v-if="editor && aiContext && enhanceAvailable" :editor="editor" :context="aiContext" />

    <!-- Entity mention suggestion popup -->
    <Teleport to="body">
      <div
        v-if="suggestionState.active && suggestionState.items.length"
        class="entity-suggestion-popup"
        :style="{ top: `${suggestionState.position.top}px`, left: `${suggestionState.position.left}px` }"
      >
        <AppButton
          v-for="(item, idx) in suggestionState.items"
          :key="item.id"
          variant="menu"
          size="body"
          block
          :active="idx === suggestionState.selectedIndex"
          @mouseenter="suggestionState.selectedIndex = idx"
          @click="selectSuggestionItem(idx)"
        >
          <span class="entity-suggestion-badge" :class="`entity-suggestion-badge--${item.entityType}`">
            {{ ENTITY_TYPE_LABELS[item.entityType] }}
          </span>
          {{ item.label }}
        </AppButton>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch, onUnmounted } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { EDITOR_MIN_HEIGHTS, type EditorSize } from "./richTextEditorSizes";
import { getCurrentUser } from "@/lib/supabase";
import { toWebP } from "@/lib/mediaConvert";
import { uploadToBucket, contentAddressedName } from "@/lib/storage";
import { useEditor, EditorContent } from "@tiptap/vue-3";
import { useHideAiPictures } from "@/composables/ai/useHideAiPictures";
import { Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";

import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import Image from "@tiptap/extension-image";
import Highlight from "@tiptap/extension-highlight";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Typography from "@tiptap/extension-typography";

// Extend Image to persist a width attribute as an inline style.
// Stored as a CSS value string, e.g. "25%", "50%", "75%", "100%".
const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        renderHTML(attrs) {
          return attrs.width ? { style: `width: ${attrs.width}; height: auto;` } : {};
        },
        parseHTML(el) {
          return (el as HTMLImageElement).style.width || null;
        },
      },
    };
  },
});
import { parseMarkdown, looksLikeMarkdown, sanitizePasteText } from "@/lib/tiptap/markdownToTiptap";
import { insertionPos } from "@/lib/tiptap/insertionPos";
import { useEnhanceAvailable } from "@/ai/useTextEnhancement";
import TextEnhanceBubble from "@/components/common/ai/TextEnhanceBubble.vue";
import { IconAlignCenter, IconAlignLeft, IconAlignRight, IconCalendarDays, IconColumns, IconDelete, IconHighlight, IconImage, IconInsertColumn, IconInsertRow, IconLensPair, IconLink, IconList, IconListOrdered, IconListTodo, IconMinus, IconQuote, IconSecret, IconRedo, IconTable, IconUnderline, IconUndo } from '@/lib/icons';
import TextAlign from "@tiptap/extension-text-align";
import { Columns } from "@/lib/tiptap/Columns";
import { CalendarEventRef } from "@/lib/tiptap/CalendarEventRef";
import type { CalendarEventRefAttrs } from "@/lib/tiptap/CalendarEventRef";
import { createEntityMentionExtension } from "@/lib/tiptap/EntityMention";
import type { EntityMentionItem, EntityMentionAttrs } from "@/lib/tiptap/EntityMention";
import type { EntityType } from "@/lib/tiptap/nodeViewTypes";
import { IllustrationSuggestion, findIllustrationSuggestion } from "@/lib/tiptap/IllustrationSuggestion";
import type { IllustrationTarget } from "@/lib/tiptap/nodeViewTypes";
import { PendingImage } from "@/lib/tiptap/PendingImage";
import { AiGenerated } from "@/lib/tiptap/AiGenerated";
import { SecretBlock } from "@/lib/tiptap/secretBlock";
import { lensPairExtensions } from "@/lib/tiptap/lensPair";
import { usePendingImageResolver } from "@/composables/usePendingImageResolver";
import { filesFrom, isImageFile } from "@/composables/usePasteFiles";

const CustomDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
  addAttributes() {
    return { twoColumn: { default: false } };
  },
});

const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  player: "PC",
  npc: "NPC",
  monster: "MON",
  location: "LOC",
  party: "PARTY",
  faction: "FAC",
  species: "SPE",
};

const {
  modelValue,
  placeholder,
  allowUpload,
  allowCalendarEvents,
  allowSecrets,
  allowLensPairs,
  entityMentionItems,
  stickyToolbar = true,
  toolbar = "full",
  aiContext,
  size = "md",
  autofocus = false,
} = defineProps<{
  modelValue: string | null | undefined;
  placeholder?: string;
  size?: EditorSize;
  allowUpload?: boolean;
  allowCalendarEvents?: boolean;
  /**
   * Offer the "DM only" passage control (#932). The server withholds these
   * blocks from every player-visible projection, so set it only on fields that
   * players can see in some form. The node itself is registered in every editor
   * regardless, so opening a field that holds a secret elsewhere cannot delete it.
   */
  allowSecrets?: boolean;
  /**
   * Offer the lens pair (#1115) on a field players never see. A pair's Deep half
   * is DM-only, and the server strips it exactly where it strips secret blocks,
   * so `allowSecrets` fields offer it already; this is for DM-only fields (an
   * NPC's lore). Never set it on a field a projection hands to players unstripped.
   */
  allowLensPairs?: boolean;
  entityMentionItems?: EntityMentionItem[];
  stickyToolbar?: boolean;
  /**
   * `full` (default): the toolbar is always shown, wrapping onto as many rows as
   * it needs. `focus`: a compact one-row toolbar that scrolls sideways and shows
   * only while this editor has focus (so one at a time on a page of several),
   * for a form of short fields on a phone. It is never sticky.
   */
  toolbar?: "full" | "focus";
  aiContext?: string;
  /** Put the cursor at the end of the text once the editor is built (a field opened by a tap). */
  autofocus?: boolean;
}>();

const isSticky = computed(() => stickyToolbar && toolbar === "full");
const hasFocus = ref(false);
/** In `focus` mode a tap on the toolbar must not take focus off the text, or the toolbar would vanish before the tap lands. */
function keepFocus(e: MouseEvent) {
  if (toolbar === "focus") e.preventDefault();
}

const emit = defineEmits<{
  "update:modelValue": [value: string];
  "insert-calendar-event": [];
  "illustration-click": [target: IllustrationTarget];
}>();

// ── Entity mention suggestion state ──────────────────────────────────────────

interface SuggestionState {
  active: boolean;
  items: EntityMentionItem[];
  selectedIndex: number;
  position: { top: number; left: number };
  command: ((item: EntityMentionItem) => void) | null;
}

const suggestionState = reactive<SuggestionState>({
  active: false,
  items: [],
  selectedIndex: 0,
  position: { top: 0, left: 0 },
  command: null,
});

function selectSuggestionItem(index: number) {
  const item = suggestionState.items[index];
  if (item && suggestionState.command) {
    suggestionState.command(item);
    suggestionState.active = false;
  }
}

// A stored mention carries no name (#932 story 3) — `EntityMentionChip`
// resolves it itself via `useMentionName`, never read back off the node's
// own attrs and never wired through here (see the comment on
// `RichTextViewer.vue`'s module-scope extension for why).
const entityMentionExtension = createEntityMentionExtension({
  items: ({ query }) =>
    (entityMentionItems ?? [])
      .filter((i) => i.label.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 8),

  render: () => ({
    onStart(p) {
      suggestionState.active = true;
      suggestionState.items = p.items as EntityMentionItem[];
      suggestionState.selectedIndex = 0;
      const rect = p.clientRect?.();
      if (rect) {
        suggestionState.position = {
          top: rect.bottom + window.scrollY + 4,
          left: rect.left + window.scrollX,
        };
      }
      suggestionState.command = (item: EntityMentionItem) => p.command(item);
    },
    onUpdate(p) {
      suggestionState.items = p.items as EntityMentionItem[];
      suggestionState.selectedIndex = 0;
      const rect = p.clientRect?.();
      if (rect) {
        suggestionState.position = {
          top: rect.bottom + window.scrollY + 4,
          left: rect.left + window.scrollX,
        };
      }
      suggestionState.command = (item: EntityMentionItem) => p.command(item);
    },
    onExit() {
      suggestionState.active = false;
      suggestionState.items = [];
      suggestionState.command = null;
    },
    onKeyDown({ event }) {
      if (!suggestionState.active || !suggestionState.items.length) return false;
      if (event.key === "ArrowDown") {
        suggestionState.selectedIndex =
          (suggestionState.selectedIndex + 1) % suggestionState.items.length;
        return true;
      }
      if (event.key === "ArrowUp") {
        suggestionState.selectedIndex =
          (suggestionState.selectedIndex - 1 + suggestionState.items.length) %
          suggestionState.items.length;
        return true;
      }
      if (event.key === "Enter") {
        selectSuggestionItem(suggestionState.selectedIndex);
        return true;
      }
      if (event.key === "Escape") {
        suggestionState.active = false;
        return true;
      }
      return false;
    },
  }),

  command: ({ editor, range, props: item }) => {
    const mentionAttrs: EntityMentionAttrs = {
      id: (item as EntityMentionItem).id,
      entityType: (item as EntityMentionItem).entityType,
    };
    editor.chain().focus().deleteRange(range).insertEntityMention(mentionAttrs).run();
  },
});

/** Recursively remove link marks from Tiptap JSON (from DnDBeyond-pasted content). */
function stripLinkMarks(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(stripLinkMarks);
  const obj = node as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (key === "marks" && Array.isArray(val)) {
      result[key] = (val as Array<{ type: string }>).filter(
        (m) => m.type !== "link",
      );
    } else {
      result[key] = stripLinkMarks(val);
    }
  }
  return result;
}

function parseContent(value: string | null | undefined): object | string | undefined {
  if (!value) return undefined;
  try {
    return stripLinkMarks(JSON.parse(value)) as object;
  } catch {
    // Legacy plain text — Tiptap will wrap in a paragraph
    return value;
  }
}

/**
 * Whether the reader has ever put a cursor in this editor — see `insertionPos`,
 * which falls back to the end of the document until they have.
 */
const cursorPlaced = ref(false);

// Hide AI art (#1178): an AI picture in the document is not painted while editing either. The
// sweep marks this wrapper, outside ProseMirror's DOM, and hides by stylesheet; the document keeps it.
const contentAreaRef = ref<HTMLElement | null>(null);
useHideAiPictures(() => contentAreaRef.value);

const editor = useEditor({
  content: parseContent(modelValue),
  autofocus: autofocus ? "end" : false,
  extensions: [
    StarterKit.configure({
      document: false,
      link: { openOnClick: false, HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" } },
    }),
    CustomDocument,
    Placeholder.configure({
      placeholder: placeholder ?? "Write something…",
    }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    ResizableImage,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Columns,
    Highlight,
    TaskList,
    // Tiptap's task-item node view drops the `data-type` its own renderHTML sets,
    // so the `li[data-type="taskItem"]` rules below (and RichTextViewer's) never
    // matched: checked items were not struck through. The node view does apply
    // configured HTMLAttributes, so the attribute is restored here (#999).
    TaskItem.configure({ nested: true, HTMLAttributes: { "data-type": "taskItem" } }),
    Typography,
    ...(allowCalendarEvents ? [CalendarEventRef] : []),
    entityMentionExtension,
    IllustrationSuggestion.configure({
      onPromptClick: (target) => emit("illustration-click", target),
    }),
    PendingImage,
    AiGenerated,
    SecretBlock.configure({ creatable: allowSecrets === true }),
    ...lensPairExtensions({ creatable: allowSecrets === true || allowLensPairs === true }),
  ],
  editorProps: {
    handlePaste(view, event) {
      // Pasted image (e.g. screenshot) → convert + upload + insert, mirroring
      // the toolbar upload button instead of embedding a huge data URL.
      if (allowUpload) {
        const img = filesFrom(event.clipboardData ?? null, isImageFile)[0];
        if (img) {
          event.preventDefault();
          void uploadImageToEditor(img);
          return true;
        }
      }
      const raw = event.clipboardData?.getData("text/plain") ?? "";
      const text = sanitizePasteText(raw);
      if (!looksLikeMarkdown(text)) return false;
      event.preventDefault();
      try {
        const content = parseMarkdown(text);
        view.dispatch(
          view.state.tr.replaceSelectionWith(
            view.state.schema.nodeFromJSON({ type: "doc", content }),
            false,
          ),
        );
      } catch {
        // Markdown parse or schema error — fall back to plain text insert
        view.dispatch(
          view.state.tr.insertText(text),
        );
      }
      return true;
    },
    transformPastedHTML(html) {
      // Strip <a> tags and font-family styles from pasted HTML
      const div = document.createElement("div");
      div.innerHTML = html;
      // Remove links but keep content
      div.querySelectorAll("a").forEach((a) => a.replaceWith(...a.childNodes));
      // Strip font-family from all style attributes
      div.querySelectorAll("[style]").forEach((el) => {
        const style = el.getAttribute("style") ?? "";
        // Remove font-family and plain font properties
        const cleaned = style
          .split(";")
          .filter((prop) => {
            const key = prop.split(":")[0]?.trim().toLowerCase();
            return key && !key.match(/^font(-family)?$/);
          })
          .join(";")
          .trim();
        if (cleaned) {
          el.setAttribute("style", cleaned);
        } else {
          el.removeAttribute("style");
        }
      });
      return div.innerHTML;
    },
    handleDrop(_view, event) {
      // Dropped image file → same convert + upload + insert path as paste.
      if (!allowUpload) return false;
      const img = filesFrom((event as DragEvent).dataTransfer ?? null, isImageFile)[0];
      if (!img) return false;
      event.preventDefault();
      void uploadImageToEditor(img);
      return true;
    },
  },
  onFocus() {
    cursorPlaced.value = true;
    hasFocus.value = true;
  },
  onBlur() {
    hasFocus.value = false;
  },
  onTransaction({ editor: e }) {
    twoColumn.value = e.state.doc.attrs.twoColumn ?? false;
  },
  onUpdate({ editor: e }) {
    // Use the editor instance from the callback, not the `editor` ref: during
    // editor construction onUpdate can fire before useEditor() has assigned the
    // ref, leaving editor.value null. The old `?? {}` fallback then emitted "{}",
    // which silently overwrote real notes with an empty object on load.
    emit("update:modelValue", JSON.stringify(e.getJSON()));
  },
});

onUnmounted(() => editor.value?.destroy());

// Pending-image anchors ("generating…" placeholders) are inserted synchronously
// but resolve asynchronously once the background job completes — the resolver
// owns its own subscriptions and swaps ready anchors for real image nodes.
const pendingImageResolver = usePendingImageResolver(() => editor.value);
watch(editor, (e) => { if (e) pendingImageResolver.scan(); }, { immediate: true });

defineExpose({
  /** Reset to an empty doc. For composer-style parents that submit and start
   *  fresh — writing to v-model can't do it, the editor only emits outward. */
  clearContent(): void {
    editor.value?.commands.clearContent(true);
  },
  insertCalendarEventRef(attrs: CalendarEventRefAttrs): void {
    editor.value?.commands.insertCalendarEventRef(attrs);
  },
  insertEntityMention(attrs: EntityMentionAttrs): void {
    editor.value?.commands.insertEntityMention(attrs);
  },
  insertImageAtCursor(src: string): void {
    const e = editor.value;
    if (!e) return;
    e.chain().focus().insertContentAt(insertionPos(e, cursorPlaced.value), { type: "image", attrs: { src } }).run();
  },
  /** Insert a "generating…" placeholder. Started from a suggestion chip, it
   *  takes the chip's place, since the chip already marks where the Chronicler
   *  meant the picture to go; otherwise (or if the chip has since been
   *  deleted) it lands at the cursor. */
  insertPendingImage(attrs: { jobId: string; prompt: string; size: string }, replacing?: IllustrationTarget | null): void {
    const e = editor.value;
    if (!e) return;
    const pending = { type: "pendingImage", attrs: { ...attrs, status: "pending", startedAt: Date.now() } };
    const suggestion = replacing ? findIllustrationSuggestion(e.state.doc, replacing) : null;
    if (suggestion) {
      e.chain()
        .insertContentAt({ from: suggestion.pos, to: suggestion.pos + suggestion.node.nodeSize }, pending)
        .run();
      pendingImageResolver.scan();
      return;
    }
    e.chain()
      .focus()
      .insertContentAt(insertionPos(e, cursorPlaced.value), [
        pending,
        { type: "paragraph" },
      ])
      .run();
    pendingImageResolver.scan();
  },
  insertMarkdownContent(md: string): void {
    const e = editor.value;
    if (!e) return;
    e.chain()
      .focus()
      .insertContentAt(insertionPos(e, cursorPlaced.value), parseMarkdown(md), { parseOptions: { preserveWhitespace: false } })
      .run();
  },
  /** Insert the Chronicler's generated markdown, wrapped in an `aiGenerated`
   *  node so `data-ai-generated`/`data-ai-model` land on the root element of
   *  the inserted content and survive Tiptap's schema round trip (#606,
   *  provenance-architecture.md §6). `aiModel` comes from the flow's
   *  `ai_provenance.model` — omitted (not "unknown") when provenance wasn't
   *  returned, since the wrapper itself is the "this is AI content" marker. */
  insertChronicleContent(md: string, aiModel?: string | null): void {
    const blocks: object[] = [];
    let last = 0;
    for (const m of md.matchAll(/^\[\[scene:\s*(.+?)\]\]\s*$/gm)) {
      const textBefore = md.slice(last, m.index!);
      if (textBefore.trim()) blocks.push(...parseMarkdown(textBefore));
      blocks.push({ type: "illustrationSuggestion", attrs: { prompt: m[1].trim() } });
      last = m.index! + m[0].length;
    }
    const textAfter = md.slice(last);
    if (textAfter.trim()) blocks.push(...parseMarkdown(textAfter));
    const e = editor.value;
    if (!blocks.length || !e) return;
    const content = [{ type: "aiGenerated", attrs: { model: aiModel ?? null }, content: blocks }];
    e.chain()
      .focus()
      .insertContentAt(insertionPos(e, cursorPlaced.value), content, { parseOptions: { preserveWhitespace: false } })
      .run();
  },
});

const IMG_SIZE_PRESETS = [
  { label: "¼", value: "25%" },
  { label: "½", value: "50%" },
  { label: "¾", value: "75%" },
  { label: "Full", value: "100%" },
] as const;

// twoColumn: legacy doc-level attribute kept for rendering existing saved content.
const twoColumn = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const uploadingImage = ref(false);

function insertImage() {
  fileInput.value?.click();
}

/** Convert → upload → insert an image File at the current selection. Shared by
 * the toolbar file picker and the paste/drop handlers. */
async function uploadImageToEditor(file: File): Promise<void> {
  if (!editor.value) return;
  uploadingImage.value = true;
  try {
    const user = getCurrentUser();
    const webpFile = await toWebP(file);
    const ext = webpFile.type === "image/jpeg" ? "jpeg" : "webp";
    const url = await uploadToBucket({
      bucket: "assetImages",
      blob: webpFile,
      path: `${user!.id}/rte-${await contentAddressedName(webpFile)}.${ext}`,
      contentAddressed: true,
      contentType: webpFile.type,
    });
    if (!url) throw new Error("upload failed");
    editor.value.chain().focus().setImage({ src: url }).run();
  } catch {
  } finally {
    uploadingImage.value = false;
  }
}

async function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  (e.target as HTMLInputElement).value = "";
  await uploadImageToEditor(file);
}

function toggleLink() {
  if (!editor.value) return;
  if (editor.value.isActive("link")) {
    editor.value.chain().focus().unsetLink().run();
  } else {
    const url = window.prompt("Enter URL");
    if (url) editor.value.chain().focus().setLink({ href: url }).run();
  }
}

function onContentAreaClick(e: MouseEvent) {
  if (!editor.value) return;
  if (editor.value.view.dom.contains(e.target as unknown as globalThis.Node)) return;
  // Only jump to end when clicking BELOW the editor content, not to the sides.
  const pmRect = editor.value.view.dom.getBoundingClientRect();
  if (e.clientY > pmRect.bottom) {
    editor.value.commands.focus("end");
  } else {
    editor.value.commands.focus();
  }
}

// ── AI text enhancement ───────────────────────────────────────────────────────

const enhanceAvailable = useEnhanceAvailable();
</script>

<style scoped>
@reference "@/assets/main.css";

/* Keep toolbar children at natural size, so a `focus` toolbar scrolls instead of squashing */
.rte-toolbar > * {
  flex-shrink: 0;
}

/* The sticky toolbar follows a long document down the page, and lets go while
 * about three lines of it are still in view rather than riding the editor's
 * bottom border out. A sticky box is held inside its container by its MARGIN
 * box, so a bottom margin makes it release that much early; the content area
 * takes the same amount back so nothing moves in the layout. */
/* A phone's one-row toolbar keeps the 44px floor on every button; it scrolls
 * sideways, so the width costs nothing. */
@media (max-width: 767px) {
  .rte-toolbar--focus :deep(button) {
    min-height: 2.75rem;
    min-width: 2.75rem;
  }
}

.rte-toolbar--sticky {
  margin-bottom: 4.5rem;
}
.rte-content-area--sticky {
  margin-top: -4.5rem;
}

.rte-content :deep(.ProseMirror) {
  @apply text-body text-foreground outline-none;
}
.rte-content :deep(.ProseMirror p) {
  @apply mb-3 leading-relaxed last:mb-0;
}
.rte-content :deep(.ProseMirror h1) {
  @apply text-heading font-bold mb-3 mt-5 first:mt-0;
}
.rte-content :deep(.ProseMirror h2) {
  @apply text-heading-sm font-bold mb-2 mt-4 first:mt-0 pb-1.5;
  border-bottom: 1px solid rgba(201, 146, 10, 0.35);
}
.rte-content :deep(.ProseMirror h3) {
  @apply text-heading-sm font-bold mb-2 mt-3 first:mt-0;
}
.rte-content :deep(.ProseMirror ul) {
  @apply list-disc pl-5 mb-3 space-y-1;
}
.rte-content :deep(.ProseMirror ol) {
  @apply list-decimal pl-5 mb-3 space-y-1;
}
.rte-content :deep(.ProseMirror blockquote) {
  @apply border-l-2 border-primary/50 pl-4 italic text-muted-foreground my-3;
}
.rte-content :deep(.ProseMirror p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  @apply text-muted-foreground/50 italic pointer-events-none float-left h-0;
}

/* Table styles */
.rte-content :deep(.ProseMirror table) {
  @apply w-full border-collapse my-3 text-sm;
}
.rte-content :deep(.ProseMirror th),
.rte-content :deep(.ProseMirror td) {
  @apply border border-border px-3 py-1.5 text-left align-top;
}
.rte-content :deep(.ProseMirror th) {
  @apply text-label-lg font-semibold bg-muted/50 text-foreground;
}
.rte-content :deep(.ProseMirror td) {
  @apply font-fell text-foreground;
}
.rte-content :deep(.ProseMirror .selectedCell) {
  @apply bg-primary/10;
}

/* Two-column layout */
.rte-two-col :deep(.ProseMirror) {
  column-count: 2;
  column-gap: 1.75rem;
  column-rule: 1px solid theme(colors.border);
}
.rte-two-col :deep(.ProseMirror table),
.rte-two-col :deep(.ProseMirror .ProseMirror-widget) {
  break-inside: avoid;
  column-span: none;
}

/* Image styles */
.rte-content :deep(.ProseMirror img) {
  @apply max-w-full rounded-md my-2;
}
.rte-content :deep(.ProseMirror img.ProseMirror-selectednode) {
  @apply ring-2 ring-primary;
}

/* Visible selection highlight (important on dark backgrounds & over images) */
.rte-content :deep(.ProseMirror) ::selection {
  background: theme(colors.primary / 30%);
}

/* Make image selection visible within a text range selection */
.rte-content :deep(.ProseMirror img) {
  outline: 2px solid transparent;
  outline-offset: 2px;
  transition: outline-color 0.1s;
}
.rte-content :deep(.ProseMirror img.ProseMirror-selectednode) {
  outline-color: theme(colors.primary);
}

/* Underline */
.rte-content :deep(.ProseMirror u) {
  @apply underline;
}

/* Highlight */
.rte-content :deep(.ProseMirror mark) {
  @apply bg-tone-caution/25 text-foreground rounded-sm px-0.5;
}

/* Link */
.rte-content :deep(.ProseMirror a) {
  @apply text-primary underline cursor-pointer;
}
.rte-content :deep(.ProseMirror a:hover) {
  @apply opacity-80;
}

/* Task list */
.rte-content :deep(.ProseMirror ul[data-type="taskList"]) {
  @apply list-none pl-1 mb-3 space-y-1;
}
.rte-content :deep(.ProseMirror li[data-type="taskItem"]) {
  @apply flex items-start gap-2;
}
.rte-content :deep(.ProseMirror li[data-type="taskItem"] > label) {
  @apply flex items-center pt-0.5 shrink-0;
}
.rte-content :deep(.ProseMirror li[data-type="taskItem"] > label > input[type="checkbox"]) {
  @apply w-3.5 h-3.5 accent-primary cursor-pointer;
}
.rte-content :deep(.ProseMirror li[data-type="taskItem"][data-checked="true"] > div) {
  @apply line-through text-muted-foreground;
}

/* Per-segment two-column block */
.rte-content :deep(.ProseMirror [data-type="columns"]) {
  column-count: 2;
  column-gap: 1.75rem;
  column-rule: 1px solid theme(colors.border);
  @apply my-3;
}

/* ── Entity mention suggestion popup ────────────────────────────────────── */
.entity-suggestion-popup {
  position: absolute;
  z-index: 9999;
  min-width: 11.25rem;
  max-width: 17.5rem;
  background: theme(colors.card);
  border: 1px solid theme(colors.border);
  border-radius: 0.5rem;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.entity-suggestion-badge {
  font-family: var(--font-cinzel, serif);
  font-size: 0.55rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  padding: 0.1rem 0.35rem;
  border-radius: 9999px;
  border: 1px solid;
  white-space: nowrap;
  flex-shrink: 0;
}
.entity-suggestion-badge--player {
  color: theme(colors.kind-player);
  border-color: theme(colors.kind-player / 40%);
  background: theme(colors.kind-player / 10%);
}
.entity-suggestion-badge--npc {
  color: theme(colors.kind-npc);
  border-color: theme(colors.kind-npc / 40%);
  background: theme(colors.kind-npc / 10%);
}
/* ── Enhance error toast transition ─────────────────────────────────────── */
.entity-suggestion-badge--monster {
  color: theme(colors.kind-monster);
  border-color: theme(colors.kind-monster / 40%);
  background: theme(colors.kind-monster / 10%);
}
.entity-suggestion-badge--location {
  color: theme(colors.kind-location);
  border-color: theme(colors.kind-location / 40%);
  background: theme(colors.kind-location / 10%);
}
.entity-suggestion-badge--party {
  color: theme(colors.kind-party);
  border-color: theme(colors.kind-party / 40%);
  background: theme(colors.kind-party / 10%);
}
.entity-suggestion-badge--faction {
  color: theme(colors.kind-faction);
  border-color: theme(colors.kind-faction / 40%);
  background: theme(colors.kind-faction / 10%);
}
.entity-suggestion-badge--species {
  color: theme(colors.kind-species);
  border-color: theme(colors.kind-species / 40%);
  background: theme(colors.kind-species / 10%);
}
</style>
