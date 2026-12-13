<template>
  <div ref="rootRef" class="flex min-h-0 min-w-0 flex-1 flex-col bg-card">
    <ScriptoriumEditorToolbar
      :editor="editor"
      @show-cover="dismissedKey = null"
    />

    <div class="flex min-h-0 flex-1">
      <!-- The themed galley: the sc-theme and look classes pull the book's own
           styling (src/scriptorium/public/styles/) onto the page being written. -->
      <div ref="scrollRef" class="relative min-h-0 min-w-0 flex-1 overflow-auto px-4 py-6">
        <!-- The sheet is the real page, drawn at a display scale by a transform,
             never CSS `zoom` (it lays text out again at the scaled size and a
             line can break differently). The box around it takes the scaled size
             so the scroll area matches what is drawn. -->
        <div class="mx-auto" :style="scaleBoxStyle">
          <div
            ref="sheetRef"
            class="relative origin-top-left"
            :style="{ width: `${geometry.width}px`, transform: `scale(${sheetScale})` }"
            :data-scale="sheetScale"
            @pointermove="onSheetPointerMove"
            @pointerleave="onSheetPointerLeave"
            @dblclick="onSheetDoubleClick"
          >
            <EditorContent
              :editor="editor"
              class="phb-editor sc-theme"
              :class="[
                ...bookSurfaceClasses({ theme, paperTone, footerStyle, inkFriendly }),
                { 'ink-friendly': inkFriendly, 'sc-sheet--column-strip': isTwoColumn },
              ]"
              :style="sheetStyle"
              data-testid="chapter-editor"
            />
            <EditorFurnitureLayer
              ref="furnitureLayerRef"
              :editor="editor"
              :chapter-id="chapter.id"
              :furniture="furniture"
              :selected-id="selectedFurnitureId"
              :geometry="sheetGeometry"
              @moved="onFurnitureMoved"
              @update:furniture="emit('update:furniture', $event)"
              @open="onFurnitureOpen"
            />
          </div>
        </div>
        <!-- Chips on the selected picture: the Illuminator one click from the page. -->
        <PictureChips
          :container="scrollRef"
          :measure="selectedPictureBox"
          :shown="selection.kind === 'picture' && canEditPicture && !workbench"
          :remeasure="[selectionVersion, sheetScale, furniture]"
          @open="(tool) => openWorkbench(tool)"
        />
        <!-- AI Enhance: rewrite the selection, on credits (#992) -->
        <TextEnhanceBubble
          v-if="editor && enhanceAvailable"
          :editor="editor"
          context="Scriptorium document"
          :style-hint="SCRIPTORIUM_STYLE[docType]"
          :context-radius="CONTEXT_RADIUS"
        />
      </div>

      <!-- The panel beside the page, never over it. From 87.5rem it is always there; below that it
           opens when something is selected and the page gives it room (it shrinks to fit), and
           closes when the writer clicks back into the text or presses its close button. Focus hides it. -->
      <aside
        v-if="!panelHidden"
        aria-label="Page panel"
        data-testid="panel-aside"
        :inert="panelOpen ? undefined : true"
        class="shrink-0 overflow-hidden border-border bg-card transition-[width] duration-200 motion-reduce:transition-none"
        :class="panelOpen ? 'w-80 border-l' : 'w-0'"
      >
        <ScriptoriumPanel
          :selection="selection"
          :editor="editor"
          :version="selectionVersion"
          :chapter-id="chapter.id"
          :furniture="furniture"
          :pictures="pictures"
          :context="pageContext"
          :can-edit-picture="canEditPicture"
          :campaign-id="campaignId"
          :page-aspect="sheetGeometry.width / sheetGeometry.height"
          :paper-tone="paperTone"
          :closable="!wide"
          @close="closePanel"
          @open-settings="emit('openSettings')"
          @add-furniture="emit('addFurniture', $event)"
          @update-item="updateItem"
          @select-furniture="emit('update:selectedFurnitureId', $event)"
          @edit-picture="(tool, created) => openWorkbench(tool, created)"
          @describe="described.start"
        />
      </aside>
    </div>

    <footer class="flex shrink-0 items-center gap-4 border-t border-border bg-muted/20 px-4 py-1.5">
      <slot name="footer" />
      <!-- Said quietly, and only for a few seconds: a layout carried a picture along with its paragraph. -->
      <span v-if="movedNotice" role="status" class="text-caption italic text-muted-foreground" data-testid="picture-moved">
        {{ movedNotice }}
      </span>
      <!-- A failed bake leaves the edited picture hidden from players, so it is said out loud. -->
      <span v-if="bakeErrors.length > 0" role="alert" class="flex items-center gap-2 text-caption text-destructive" data-testid="bake-failed">
        An edited picture could not be saved, so players do not see it yet.
        <AppButton size="xs" variant="ghost" label="Try again" @click="retryBakes" />
      </span>
      <span class="ml-auto text-caption italic text-muted-foreground">{{ wordCount }} words</span>
      <span v-if="pagesLabel" class="text-caption italic text-muted-foreground">{{ pagesLabel }}</span>
    </footer>

    <!-- The Illuminator over the book: Done returns to this page, Cancel drops what was done in it. -->
    <IlluminatorWorkbench
      v-if="workbench"
      :original="workbench.original"
      :settings="workbench.settings"
      :name="workbench.name"
      :done-label="`Done, back to ${workbench.pageLabel}`"
      :user-id="currentUserId()"
      :document-id="documentId"
      :campaign-id="campaignId"
      :art-look="artLook"
      :start-tool="workbench.tool"
      :page-aspect="workbench.pageAspect"
      @done="onWorkbenchDone"
      @flatten="onWorkbenchFlatten"
      @cancel="onWorkbenchCancel"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * One chapter of a book in a Tiptap editor, saving itself (#1115 story 13).
 *
 * Mounted once per chapter (the shell keys it on the chapter id), so a chapter
 * switch is a new editor and a new autosave: the one being left saves on its
 * way out (`saveNow`, which the chapter list awaits first, and the unmount
 * flush as the backstop).
 *
 * The autosave draft is only an edit counter. The body is a Tiptap document
 * that can be megabytes, and a deep watch over a copy of it on every keystroke
 * is exactly the cost chapters exist to avoid; the JSON is read once, when a
 * save actually goes out.
 */
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { useEditor, EditorContent } from "@tiptap/vue-3";
import type { JSONContent } from "@tiptap/core";
import { useMediaQuery } from "@vueuse/core";
import { prefersReducedMotion } from "@/lib/motion";
import { createScriptoriumExtensions } from "@/scriptorium/lib/scriptoriumExtensions";
import { PageFlow } from "@/scriptorium/tiptap/pageFlow";
import { FurnitureUnderlay } from "@/scriptorium/tiptap/furnitureUnderlay";
import AppButton from "@/components/common/controls/AppButton.vue";
import { movedNoticeText } from "@/scriptorium/lib/furniture/movedNotice";
import { useFurnitureEditing } from "@/scriptorium/composables/useFurnitureEditing";
import { useEditorPictures } from "@/scriptorium/composables/useEditorPictures";
import { useDescribedPictures } from "@/scriptorium/composables/useDescribedPictures";
import { selectionKey, useScriptoriumSelection } from "@/scriptorium/composables/useScriptoriumSelection";
import type { PanelPageContext } from "@/scriptorium/lib/panel/pageInfo";
import IlluminatorWorkbench from "@/illuminator/public/components/IlluminatorWorkbench.vue";
import EditorFurnitureLayer from "@/scriptorium/components/EditorFurnitureLayer.vue";
import PictureChips from "@/scriptorium/components/PictureChips.vue";
import { pictureNodeAt } from "@/scriptorium/components/pictureAtTarget";
import { NodeSelection } from "@tiptap/pm/state";
import type { ChapterFlow } from "@/scriptorium/lib/pageFlow/types";
import { useAutosave, type AutosaveStatus } from "@/composables/useAutosave";
import { useSaveChapter } from "@/scriptorium/public/composables/useScriptoriumChapters";
import { usePictureEditing } from "@/scriptorium/composables/usePictureEditing";
import { useHideAiPictures } from "@/composables/ai/useHideAiPictures";
import { usePaintQuotaRefresh } from "@/scriptorium/composables/usePaintQuotaRefresh";
import { countWords } from "@/scriptorium/lib/chapterTitle";
import { bookSurfaceClasses, bookSurfaceStyle, scriptoriumLook } from "@/scriptorium/public/lib/looks";
import { isArtLook } from "@edge-shared/scriptoriumLookStyles.ts";
import { pageGeometry, pageGeometryCssVars } from "@/scriptorium/lib/pageGeometry";
import { storeToRefs } from "pinia";
import { useScriptoriumUiStore } from "@/scriptorium/stores/ui";
import { zoomAnchorPoint, zoomAnchorSpot, zoomScale, zoomScrollDelta } from "@/scriptorium/lib/zoom";
import { scaledBoxSize } from "@/scriptorium/composables/useScriptoriumZoom";
import { useEnhanceAvailable } from "@/ai/useTextEnhancement";
import TextEnhanceBubble from "@/components/common/ai/TextEnhanceBubble.vue";
import ScriptoriumPanel from "@/scriptorium/components/panel/ScriptoriumPanel.vue";
import ScriptoriumEditorToolbar from "@/scriptorium/components/ScriptoriumEditorToolbar.vue";
import type {
  FurnitureKind,
  PageFurnitureItem,
  ScriptoriumChapter,
  ScriptoriumDocType,
  ScriptoriumFooterStyle,
  ScriptoriumPageSize,
  ScriptoriumPaperTone,
  ScriptoriumTheme,
} from "@/scriptorium/public/types";

const {
  chapter,
  documentId,
  campaignId,
  theme,
  docType,
  pageSize,
  isTwoColumn,
  inkFriendly,
  paperTone,
  footerStyle,
  pagesLabel = null,
  flow = null,
  furniture,
  selectedFurnitureId,
  pageContext,
  panelHidden = false,
} = defineProps<{
  chapter: ScriptoriumChapter;
  documentId: string;
  /** The book's campaign (null for an account-wide book): AI picture actions run only in the active one. */
  campaignId: string | null;
  theme: ScriptoriumTheme;
  docType: ScriptoriumDocType;
  pageSize: ScriptoriumPageSize;
  isTwoColumn: boolean;
  inkFriendly: boolean;
  /** The book's own paper and footer style (null = the look's own paper, plain footer). */
  paperTone: ScriptoriumPaperTone | null;
  footerStyle: ScriptoriumFooterStyle;
  /** "Pages 175 to 191", from the layout, when the book has been laid out. */
  pagesLabel?: string | null;
  /** Where the preview starts this chapter's pages and columns; null shows one continuous sheet. */
  flow?: ChapterFlow | null;
  /** The book's page furniture: pictures placed on pages, drawn on the editor's pages in Split. */
  furniture: PageFurnitureItem[];
  selectedFurnitureId: string | null;
  /** What the panel says about the page: the paper, the chapter's place, the book's page numbers. */
  pageContext: PanelPageContext;
  /** Focus hides the panel with the chapter list. */
  panelHidden?: boolean;
}>();

const emit = defineEmits<{
  /** The chapter's text changed (every edit): feeds the live preview. */
  edit: [json: JSONContent];
  status: [state: { status: AutosaveStatus; error: string }];
  /** The author typed (not a load): the shell flips an AI-drafted book's provenance on the first one. */
  userEdit: [];
  /** The editor exists: a block waiting to be focused can be. */
  ready: [];
  addFurniture: [kind: FurnitureKind];
  "update:furniture": [items: PageFurnitureItem[]];
  "update:selectedFurnitureId": [id: string | null];
  /** The panel's "Book settings" link. */
  openSettings: [];
}>();

const geometry = computed(() => pageGeometry(pageSize, isTwoColumn));
// The Illuminator asks for AI pictures in the book's look, so it is handed the look rather than the theme.
const artLook = computed(() => {
  const { id, label } = scriptoriumLook(theme);
  return { label, id: isArtLook(id) ? id : null };
});
const { scriptoriumZoom: zoom, scriptoriumDrawnScale: drawnScale } = storeToRefs(useScriptoriumUiStore());
const sheetScale = ref(1);
const sheetHeight = ref(0);
const scrollRef = ref<HTMLElement | null>(null);
const sheetRef = ref<HTMLElement | null>(null);
// Hide AI art (#1178): an AI picture collapses on the page being written, never in the document.
useHideAiPictures(() => sheetRef.value, { wrapper: ".sc-img-wrap" });
// --sc-sheet-scale is read by later waves (a drag measured on screen needs it).
const sheetStyle = computed(() => ({
  ...pageGeometryCssVars(geometry.value),
  ...bookSurfaceStyle({ paperTone, inkFriendly }),
  "--sc-sheet-scale": String(sheetScale.value),
}));
const scaleBoxStyle = computed(() => {
  const { width, height } = scaledBoxSize(
    { w: geometry.value.width, h: sheetHeight.value || geometry.value.height },
    sheetScale.value,
  );
  return { width: `${width}px`, height: `${height}px` };
});

/** Side padding of the scroll box (px-4 on both sides), in px: page geometry is px throughout. */
const PANE_GUTTER_PX = 32;
function measureSheet() {
  const pane = scrollRef.value;
  const sheet = sheetRef.value;
  if (!pane || !sheet) return;
  const available = pane.clientWidth - PANE_GUTTER_PX;
  sheetScale.value = zoomScale(zoom.value, available, geometry.value.width);
  drawnScale.value = sheetScale.value;
  sheetHeight.value = sheet.offsetHeight;
}
let sheetObserver: ResizeObserver | null = null;
onMounted(() => {
  measureSheet();
  if (typeof ResizeObserver === "undefined") return;
  sheetObserver = new ResizeObserver(measureSheet);
  if (scrollRef.value) sheetObserver.observe(scrollRef.value);
  if (sheetRef.value) sheetObserver.observe(sheetRef.value);
});
watch(geometry, () => measureSheet(), { flush: "post" });
/** The spot a zoom keeps in place, on screen (zoomAnchorSpot). */
function zoomAnchorOnScreen(pane: HTMLElement): { x: number; y: number } {
  const box = pane.getBoundingClientRect();
  const view = { left: box.left, top: box.top, width: pane.clientWidth, height: pane.clientHeight };
  const ed = editor.value;
  return zoomAnchorSpot(view, ed && !ed.isDestroyed ? ed.view.coordsAtPos(ed.state.selection.from) : null);
}
// A new zoom keeps the spot the writer was looking at where it was (zoomAnchorPoint).
watch(zoom, async () => {
  const pane = scrollRef.value;
  const sheet = sheetRef.value;
  const before = sheetScale.value;
  const anchor = pane && sheet ? zoomAnchorOnScreen(pane) : null;
  const sheetBefore = sheet?.getBoundingClientRect();
  measureSheet();
  await nextTick();
  if (!pane || !sheet || !anchor || !sheetBefore || before <= 0) return;
  const sheetAfter = sheet.getBoundingClientRect();
  const px = zoomAnchorPoint(anchor.x, sheetBefore.left, before);
  const py = zoomAnchorPoint(anchor.y, sheetBefore.top, before);
  pane.scrollLeft += zoomScrollDelta(px, sheetAfter.left, sheetScale.value, anchor.x);
  pane.scrollTop += zoomScrollDelta(py, sheetAfter.top, sheetScale.value, anchor.y);
});


const wordCount = ref(countWords(chapter.content));

/** The body as the server last had it (or as last sent), serialised: what removed images are diffed against. */
let savedJson = JSON.stringify(chapter.content);
let sentJson = savedJson;

const draft = reactive({ edits: 0 });
const { mutateAsync: saveChapter } = useSaveChapter();

const editor = useEditor({
  content: chapter.content,
  // PageFlow and FurnitureUnderlay are the editor's alone: the pages of the preview, and a surface behind the text for art.
  extensions: [...createScriptoriumExtensions(), PageFlow, FurnitureUnderlay],
  onCreate({ editor: created }) {
    emit("edit", created.getJSON());
    emit("ready");
  },
  onUpdate({ editor: updated }) {
    const json = updated.getJSON();
    wordCount.value = countWords(json);
    draft.edits++;
    emit("edit", json);
    emit("userEdit");
  },
});

// The preview lays out on a debounce; each layout hands the editor its pages.
// The flow carries block ids, which the editor assigns just after it is
// created, so it is set once the editor exists.
watch(
  [() => flow, editor],
  ([value, ed]) => {
    if (ed && !ed.isDestroyed) ed.commands.setChapterFlow(value);
  },
  { immediate: true },
);

const refreshPaintQuota = usePaintQuotaRefresh();
const autosave = useAutosave({
  draft,
  initial: () => ({ edits: 0 }),
  equal: (a, b) => a.edits === b.edits,
  async save() {
    const ed = editor.value;
    if (!ed) return;
    const content = ed.getJSON();
    const json = JSON.stringify(content);
    sentJson = json;
    const previous = savedJson;
    await saveChapter({ id: chapter.id, documentId, content });
    savedJson = json;
    refreshPaintQuota(previous, json);
    // A picture this edit dropped is released by the server once no row names it (#1422).
  },
  errorMessage: "Could not save your changes",
});

watch(
  () => [autosave.status.value, autosave.saveError.value] as const,
  ([status, error]) => emit("status", { status, error }),
  { immediate: true },
);

// The chapter changed on the server under us (another device, a restore). Our
// own save's echo is not that: it carries the JSON we just sent.
watch(
  () => chapter.updated_at,
  () => {
    const ed = editor.value;
    if (!ed || autosave.dirty.value || autosave.saving.value) return;
    const incoming = JSON.stringify(chapter.content);
    if (incoming === savedJson || incoming === sentJson) return;
    ed.commands.setContent(chapter.content, { emitUpdate: false });
    savedJson = incoming;
    sentJson = incoming;
    wordCount.value = countWords(chapter.content);
    emit("edit", chapter.content);
  },
);

/** Puts the cursor in a block (found by its stable id) and scrolls the page to it. */
function focusBlock(blockId: string): boolean {
  const ed = editor.value;
  if (!ed) return false;
  let target: number | null = null;
  ed.state.doc.descendants((node, pos) => {
    if (target !== null) return false;
    if (node.attrs?.blockId === blockId) {
      target = pos;
      return false;
    }
    return true;
  });
  if (target === null) return false;
  ed.chain().focus().setTextSelection(target + 1).run();
  void Promise.resolve().then(() => {
    document
      .querySelector(`.phb-editor [data-block-id="${CSS.escape(blockId)}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  });
  return true;
}

/** The id of the top-level block at the cursor, for anchoring new furniture to it. */
function blockIdAtCursor(): string | null {
  const ed = editor.value;
  if (!ed) return null;
  try {
    const id = ed.state.selection.$from.node(1)?.attrs?.blockId;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

const sheetGeometry = computed(() => ({
  width: geometry.value.width,
  height: geometry.value.height,
  marginTop: geometry.value.margins.top,
}));

// Drag, resize and select furniture on the sheet. The container is the whole
// sheet, so a click anywhere outside an item (the text) deselects.
const furnitureLayerRef = ref<InstanceType<typeof EditorFurnitureLayer> | null>(null);
useFurnitureEditing({
  container: sheetRef,
  enabled: () => flow !== null,
  // Pictures behind the text: a press where there is no text, or on the hover handle.
  hitTest: (e) => furnitureLayerRef.value?.hitTest(e) ?? null,
  items: () => furniture,
  onChange: (items) => emit("update:furniture", items),
  onSelect: (id) => {
    if (id !== selectedFurnitureId) emit("update:selectedFurnitureId", id);
  },
});

// Hover over the sheet: the handle for a picture behind the text, and a move
// cursor where a press would pick one. At most once per animation frame.
let hoverFrame = 0;
let hoverPoint: { x: number; y: number } | null = null;
function onSheetPointerMove(e: PointerEvent) {
  if (flow === null || e.buttons !== 0) return;
  hoverPoint = { x: e.clientX, y: e.clientY };
  if (hoverFrame) return;
  hoverFrame = requestAnimationFrame(() => {
    hoverFrame = 0;
    const sheet = sheetRef.value;
    const point = hoverPoint;
    if (!sheet || !point) return;
    sheet.style.cursor = furnitureLayerRef.value?.hover(point) ? "move" : "";
  });
}
function onSheetPointerLeave() {
  cancelAnimationFrame(hoverFrame);
  hoverFrame = 0;
  hoverPoint = null;
  furnitureLayerRef.value?.clearHover();
  if (sheetRef.value) sheetRef.value.style.cursor = "";
}
onUnmounted(() => cancelAnimationFrame(hoverFrame));

/** The footer line shown for a few seconds after a layout carries a picture to another page. */
const movedNotice = ref("");
const NOTICE_MS = 6000;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
function onFurnitureMoved(pages: number[]) {
  movedNotice.value = movedNoticeText(pages);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (movedNotice.value = ""), NOTICE_MS);
}
onUnmounted(() => clearTimeout(noticeTimer));

// ── The panel beside the page (#1176) ───────────────────────────────────────
const rootRef = ref<HTMLElement | null>(null);
const { selection, version: selectionVersion } = useScriptoriumSelection({
  editor,
  furniture: () => {
    const item = furniture.find((f) => f.id === selectedFurnitureId);
    return item ? { id: item.id, kind: item.kind } : null;
  },
});
const pictures = useEditorPictures({
  editor,
  chapterId: () => chapter.id,
  geometry: () => sheetGeometry.value,
  furniture: () => furniture,
  setFurniture: (items) => emit("update:furniture", items),
  select: (id) => emit("update:selectedFurnitureId", id),
  sheet: () => sheetRef.value,
});

// ── Describe it (#1176): a picture painted in the background while the writer keeps writing ──
const described = useDescribedPictures({ pictures, pageAspect: () => sheetGeometry.value.width / sheetGeometry.value.height });
// A reload mid-paint leaves the picture marked: wait for its job again once the editor exists.
watch(editor, (ed) => { if (ed) described.resume(); }, { immediate: true });

// ── The Illuminator in the book (#1176 story 9b) ────────────────────────────
const { canEditPicture, workbench, openWorkbench, onWorkbenchDone, onWorkbenchFlatten, onWorkbenchCancel, currentUserId, bakeErrors, retryBakes } = usePictureEditing({
  editor,
  selection,
  version: selectionVersion,
  pictures,
  furniture: () => furniture,
  setFurniture: (items) => emit("update:furniture", items),
  firstPageLabel: () => pageContext.firstPageLabel,
  sheet: () => sheetRef.value,
  pageAspect: () => sheetGeometry.value.width / sheetGeometry.value.height,
});
/** The selected picture's box on screen, for the chips: the node's img, or the placed art's element. */
function selectedPictureBox(): DOMRect | null {
  const sel = selection.value;
  const ed = editor.value;
  if (sel.kind !== "picture") return null;
  if (sel.source === "furniture") {
    return sheetRef.value?.querySelector(`[data-furniture-id="${CSS.escape(sel.id)}"]`)?.getBoundingClientRect() ?? null;
  }
  if (!ed || ed.isDestroyed) return null;
  const dom = ed.view.nodeDOM(sel.pos);
  if (!(dom instanceof HTMLElement)) return null;
  return (dom instanceof HTMLImageElement ? dom : dom.querySelector("img") ?? dom).getBoundingClientRect();
}

/** Double-clicking a picture in the text opens the Illuminator on it (openWorkbench says nothing for one it cannot edit). */
function onSheetDoubleClick(e: MouseEvent) {
  const ed = editor.value;
  if (!ed) return;
  const pos = pictureNodeAt(ed, e.target);
  if (pos === null) return;
  ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, pos)));
  openWorkbench();
}

/**
 * A double-click on art placed on the page: select it, then open once the selection has caught up, which is the
 * parent's next render. Nothing waits past that: an "open" left pending when the selection went elsewhere (the parent
 * ignored the select, or a footer kept the panel) would fire on a later, ordinary click on that art.
 */
async function onFurnitureOpen(id: string) {
  const isIt = () => {
    const now = selection.value;
    return now.kind === "picture" && now.source === "furniture" && now.id === id;
  };
  if (!isIt()) {
    emit("update:selectedFurnitureId", id);
    await nextTick();
  }
  if (isIt()) openWorkbench();
}
function updateItem(item: PageFurnitureItem) {
  emit("update:furniture", furniture.map((f) => (f.id === item.id ? item : f)));
}

/** From this width the page and the panel sit side by side with room to spare; below it the panel comes and goes. */
const wide = useMediaQuery("(width >= 87.5rem)");
/** The selection the writer closed the panel on; a different selection opens it again. */
const dismissedKey = ref<string | null>(null);
const closedOn = computed(() => selectionKey(selection.value));
const panelOpen = computed(() => {
  if (wide.value) return true;
  return selection.value.kind !== "page" && dismissedKey.value !== closedOn.value;
});
function closePanel() {
  dismissedKey.value = closedOn.value;
}
// Clicking back into the text ends the dismissal: the same picture selected later opens the panel again.
watch(selection, (now) => {
  if (now.kind === "page") dismissedKey.value = null;
});


const SCRIPTORIUM_STYLE: Partial<Record<ScriptoriumDocType, string>> = {
  spell:
    "2024 Player's Handbook spell description: present tense, mechanical precision, second-person address ('you'). No preamble.",
  monster:
    "2024 Monster Manual lore: third-person, atmospheric, present tense. One to two paragraphs.",
  item: "2024 Dungeon Master's Guide item entry: one evocative flavour sentence followed by concise property text.",
  adventure:
    "D&D read-aloud boxed text or DM narrative: infer register from surrounding content. Present tense.",
  background:
    "2024 Player's Handbook background feature: one paragraph, present tense, describes what the character can do.",
  location:
    "D&D sourcebook location description: open with the most striking sensory detail, present tense, two paragraphs.",
  class:
    "2024 Player's Handbook class feature: 'At Nth level, you gain…' voice, present tense, precise.",
  subclass:
    "2024 Player's Handbook subclass feature description, same voice as class features.",
  race: "2024 Player's Handbook species description: third-person, present tense, one to two paragraphs.",
};
const CONTEXT_RADIUS = 300;
const enhanceAvailable = useEnhanceAvailable();

onUnmounted(() => {
  sheetObserver?.disconnect();
  editor.value?.destroy();
});

/**
 * Brings page `page` of this chapter into view (the export's print check names
 * pages). Page 1 is the top of the sheet; a later page starts at its gap, which
 * exists once the chapter is laid out, so this says whether it found it.
 */
function scrollToPage(page: number): boolean {
  const ed = editor.value;
  if (!ed || ed.isDestroyed) return false;
  const root = ed.view.dom as HTMLElement;
  const target = page <= 1 ? root : root.querySelector<HTMLElement>(`.sc-flow-gap[data-page="${page}"]`);
  if (!target) return false;
  target.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  return true;
}

defineExpose({
  editor,
  saveNow: autosave.saveNow,
  focusBlock,
  scrollToPage,
  blockIdAtCursor,
  dirty: autosave.dirty,
  hold: autosave.hold,
  release: autosave.release,
});
</script>
