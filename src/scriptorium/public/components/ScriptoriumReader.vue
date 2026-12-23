<template>
  <div class="flex h-full min-h-0 flex-col bg-background">
    <!-- Compact phone header — back, title, what it is + where it lives. Mirrors
         QuestPhoneTopBar's shape (copied, not re-derived: see goBack below). -->
    <header
      class="sticky top-0 z-10 flex min-h-13 items-center gap-2 border-b border-border bg-card px-2 py-2"
    >
      <AppButton
        variant="ghost"
        size="icon-sm"
        shape="pill"
        :class="ICON_TOUCH_TARGET"
        :icon="IconChevronLeft"
        icon-size="lg"
        aria-label="Back to Scriptorium"
        @click="goBack"
      />
      <div class="min-w-0 flex-1">
        <p class="truncate font-cinzel text-body font-bold leading-tight text-foreground">
          {{ book.title }}
        </p>
        <p class="truncate font-fell text-caption text-muted-foreground">
          {{ kindLabel }} · {{ scopeLabel }}
        </p>
      </div>
      <slot name="bar" />
    </header>

    <!-- Their own row: beside the title they left it no width at all on a phone (#1459). -->
    <div v-if="$slots.actions" class="border-b border-border bg-card px-3 py-2">
      <slot name="actions" />
    </div>

    <!-- A book opens on its chapters (frame 07). A single chapter, a handout's
         own page, opens directly: a one-line list would be a step for nothing. -->
    <nav v-if="showContents" aria-label="Chapters" class="min-h-0 flex-1 overflow-y-auto">
      <p class="px-5 pt-3 pb-1 text-caption text-muted-foreground">{{ chapters.length }} chapters</p>
      <ul>
        <li v-for="entry in chapters" :key="entry.id" class="border-b border-border/60">
          <AppButton variant="menu" size="md" block class="min-h-13 px-5 text-body" @click="open(entry.id)">
            <span class="min-w-0 flex-1 truncate">{{ chapterName(entry.title) }}</span>
          </AppButton>
        </li>
      </ul>
    </nav>

    <template v-else>
      <div v-if="multiple" class="flex items-center gap-2 border-b border-border px-3 py-2">
        <AppButton
          variant="subtle"
          size="md"
          class="min-h-11"
          :icon="IconChevronLeft"
          label="Contents"
          @click="openId = null"
        />
        <p class="min-w-0 flex-1 truncate text-right text-caption text-muted-foreground">{{ shownTitle }}</p>
      </div>

      <!-- The chapter, as one flowing column — sc-theme + the theme class give it
           the same palette/typography as the desktop galley; ScriptoriumReader's
           own scoped styles below undo everything that assumes a physical page. -->
      <!-- The surface is the paper and, with it, the page the dressing is drawn on; the text scrolls over it. -->
      <div ref="surfaceRef" class="sc-theme relative min-h-0 flex-1" :class="[...surfaceClasses, { 'sc-dressed': dressed }]" :style="surfaceStyle">
        <div ref="scrollRef" class="sc-theme absolute inset-0 overflow-y-auto px-4 py-4" :class="themeClass">
          <LoadingSpinner v-if="loading || !shown" />
          <ScriptoriumDocumentView v-else :document="book" :content="shown.content" :art="shown.art" layout="reader" :audience="audience" />
        </div>
      </div>

      <footer v-if="multiple && shownIndex >= 0" class="flex justify-between gap-2 border-t border-border px-3 py-2">
        <AppButton
          v-if="previous"
          variant="subtle"
          size="md"
          class="min-h-11 min-w-0"
          :label="`← ${chapterName(previous.title)}`"
          @click="open(previous.id)"
        />
        <span v-else />
        <AppButton
          v-if="next"
          variant="subtle"
          size="md"
          class="min-h-11 min-w-0"
          :label="`${chapterName(next.title)} →`"
          @click="open(next.id)"
        />
      </footer>
    </template>
  </div>
</template>

<script setup lang="ts">
/*
 * Scriptorium on a phone is a reader (#915 story 7) — an e-book column, not
 * the desktop galley shrunk down. A book is chapters (#1115): it opens on its
 * chapter list and each chapter reads on its own, with the previous and next
 * chapter at the foot; a single-chapter document (every handout) opens straight
 * on its page. Wraps ScriptoriumDocumentView (the same read-only renderer the
 * quest-runner handout uses) rather than building a second one; every
 * phone-only adjustment (cover-as-card, full-width images, scrollable tables,
 * hiding the pagination furniture) lives in this component's own scoped
 * styles below, never in the shared theme CSS.
 *
 * The parent owns the data: it passes the chapter list and the chapter to show,
 * and loads whichever one `selectChapter` asks for. With one chapter the reader
 * asks for it itself, once, so a parent never special-cases a handout.
 */
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import type { JSONContent } from "@tiptap/core";
import AppButton from "@/components/common/controls/AppButton.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { ICON_TOUCH_TARGET } from "@/components/common/controls/appButtonVariants";
import { IconChevronLeft } from "@/lib/icons";
import ScriptoriumDocumentView from "@/scriptorium/public/components/ScriptoriumDocumentView.vue";
import type { PlacedArt } from "@/scriptorium/public/lib/placedArtInFlow";
import { documentScopeOf } from "@/scriptorium/public/lib/documentScope";
import { DOC_TYPES } from "@/scriptorium/public/lib/editorConstants";
import { KIND_LABELS } from "@/scriptorium/public/lib/documentCardMeta";
import { useCampaignStore } from "@/stores/campaign";
import { useAllDmCampaigns } from "@/composables/campaign/useCampaigns";
import type { ReadableBook } from "@/scriptorium/public/types";
import { bookSurfaceClasses, bookSurfaceStyle } from "@/scriptorium/public/lib/looks";
import { parseDressing } from "@/scriptorium/dressing/dressing";
import { usePageDressing } from "@/scriptorium/dressing/usePageDressing";

const {
  book,
  chapters,
  chapter,
  loading = false,
  audience = "dm",
  backTo = "/scriptorium",
} = defineProps<{
  book: ReadableBook;
  chapters: { id: string; title: string }[];
  /** The chapter to show once one is chosen (the only one, for a handout); null while it loads. */
  chapter: { id: string; title: string; content: JSONContent; art?: PlacedArt[] } | null;
  loading?: boolean;
  /** Passed through to the renderer; "player" shows only what the handout
   *  itself reveals of each embedded entity (#970). */
  audience?: "dm" | "player";
  /** Where Back goes when there is no history to return to. */
  backTo?: string;
}>();

const emit = defineEmits<{ selectChapter: [id: string] }>();

const router = useRouter();

function goBack() {
  // Same "back if there's history, else the list" rule as the NPC sheet and
  // QuestPhoneTopBar — copied, not re-derived.
  if (window.history.length > 1) router.back();
  else void router.push(backTo);
}

const surfaceStyle = computed(() => bookSurfaceStyle({ paperTone: book.paper_tone }));
const themeClass = computed(() => bookSurfaceClasses({ theme: book.theme, paperTone: book.paper_tone }));
const surfaceClasses = computed(() => [...themeClass.value, "sc-paper-surface"]);
const surfaceRef = ref<HTMLElement | null>(null);
// The player's handout carries its dressing as it carries its paper (get_player_handout).
const dressing = computed(() => parseDressing(book.page_dressing));
const { dressed } = usePageDressing(() => surfaceRef.value, {
  dressing: () => dressing.value,
  handout: () => book.kind === "handout",
});
// The doc type is the DM's own filing ("Custom", "Adventure Module"); to a
// player the document is simply a handout or a book the DM gave them.
const kindLabel = computed(() => (audience === "player" ? KIND_LABELS[book.kind] : DOC_TYPES[book.doc_type].label));

const { activeCampaignId, activeCampaign } = storeToRefs(useCampaignStore());
// Only a DM's document can sit in a campaign other than the active one; a
// player's handout always belongs to the campaign they have open, so a player
// never needs (or may read) the DM's campaign list.
const { data: allDmCampaigns } = useAllDmCampaigns({ enabled: audience !== "player" });

const scopeLabel = computed(() => {
  const scope = documentScopeOf(book, activeCampaignId.value);
  if (scope === "general") return "General";
  if (scope === "campaign") return activeCampaign.value?.name ?? "This campaign";
  return allDmCampaigns.value?.find((c) => c.id === book.campaign_id)?.name ?? "Other campaign";
});

const multiple = computed(() => chapters.length > 1);
// The chapter being read; null is the contents list (only a book has one).
const openId = ref<string | null>(null);
const showContents = computed(() => multiple.value && openId.value === null);

// A one-chapter document has nothing to choose: ask for its page. And a chapter
// the DM deleted or merged while it was open sends the reader back to the
// contents, rather than waiting on a chapter that will never arrive.
watch(
  () => chapters,
  (list) => {
    if (openId.value !== null && !list.some((c) => c.id === openId.value)) openId.value = null;
    if (list.length === 1) emit("selectChapter", list[0].id);
  },
  { immediate: true },
);

function open(id: string) {
  openId.value = id;
  emit("selectChapter", id);
}

const shownId = computed(() => (multiple.value ? openId.value : chapters.length ? chapters[0].id : null));
// Held back until the parent has loaded the chapter that was asked for.
const shown = computed(() => (chapter && chapter.id === shownId.value ? chapter : null));
const shownIndex = computed(() => chapters.findIndex((c) => c.id === shownId.value));
const previous = computed(() => (shownIndex.value > 0 ? chapters[shownIndex.value - 1] : null));
const next = computed(() =>
  shownIndex.value >= 0 && shownIndex.value < chapters.length - 1 ? chapters[shownIndex.value + 1] : null,
);
const shownTitle = computed(() => shownIndex.value >= 0 ? chapterName(chapters[shownIndex.value].title) : "");

// A chapter is named by its first heading; one without a heading yet has no name.
function chapterName(title: string): string {
  return title || "Untitled chapter";
}

const scrollRef = ref<HTMLElement | null>(null);
// Prev and next land at the top of the new chapter, not wherever the last one ended.
watch(shownId, () => {
  if (scrollRef.value) scrollRef.value.scrollTop = 0;
});
</script>

<style scoped>
/*
 * Reader-only overrides on top of the shared sc-theme content (theme-base.css
 * + theme-<name>.css). Those files stay untouched on purpose — another #915
 * story is editing them concurrently — so every phone-reading adjustment
 * lives here instead, reached through :deep() rather than a global class.
 */

/* A paginated book turns these into real page/column breaks; a flowing
   reader has no pages to turn. A page break becomes a quiet section rule
   (still marks a real seam in the author's intent); a column break is
   genuinely nothing here, same as it already renders in a single-column
   galley. */
:deep(.sc-page-break) {
  height: 1px;
  margin: 1.5rem 0;
  background: linear-gradient(
    to right,
    transparent,
    color-mix(in srgb, var(--sc-accent) 35%, transparent),
    transparent
  );
}
:deep(.sc-column-break) {
  display: none;
}

/* Wide blocks span both columns of a two-column layout the reader never has
   — left alone `column-span: all` is already inert, this just trims the
   theme's block spacing back to ordinary prose rhythm. */
:deep(.sc-wide) {
  margin: 0.75rem 0;
}

/* The empty TOC placeholder never fills in outside the paginated book — only
   injectPagedToc, run against the printed pages, can number it (see
   pagedToc.ts). The reader's own tappable list above stands in for it. */
:deep(.sc-toc-placeholder) {
  display: none;
}

/* Cover pages are laid out for a full physical page: their children are
   `position: absolute` against a height only the print stylesheet sets (see
   pagedPreviewCss.ts) — with no page there's no height, so left alone the
   node would render as a case of overflow:hidden 0px. Here it's a compact
   hero/closing card instead. `!important` matches the technique the galley
   itself already uses for this exact node (scriptorium-editor.css), because
   the cover's own children are positioned via inline styles no ordinary rule
   can outrank. */
:deep(div[data-type="coverPage"]) {
  height: 18rem !important;
  border-radius: 0.75rem;
  margin: 0 0 1.25rem;
}
/* The cover's own title/subtitle/part-number sizes (coverPage.ts's
   FRONT_TITLE_STYLE etc.) are inline styles sized for a full physical page —
   up to 4.5rem — and clip hard against a card this short. Every variant's
   text shrinks uniformly rather than tuning each one's own inline padding,
   which isn't reachable without fragile exact-string style selectors. */
:deep(div[data-type="coverPage"] h1) {
  font-size: 1.375rem !important;
  line-height: 1.2 !important;
}
:deep(div[data-type="coverPage"] p) {
  font-size: 0.8rem !important;
}
/* A back cover is mostly text (a heading, three blurbs, a tagline), laid out
   against a full page: an art strip over the top third and the text pinned
   below it. Squeezed into the 18rem card it was cut off, and as the last thing
   in the document it left the end of the book unreachable. On a phone it
   flows instead: the strip becomes a band, the text follows it at its own
   height. */
:deep(div[data-type="coverPage"][data-variant="back"]) {
  height: auto !important;
}
:deep(div[data-type="coverPage"][data-variant="back"] > div) {
  position: static !important;
}
:deep(div[data-type="coverPage"][data-variant="back"] > div:first-child) {
  height: 8rem !important;
}
:deep(div[data-type="coverPage"][data-variant="back"] > div:last-child) {
  padding: 1rem !important;
}

/* The same goes for the padding round a cover's text (INSIDE_TEXT_STYLE etc.,
   up to 3rem): on a card this short it lifted the inside cover's two-line
   title up into the art above it. */
:deep(div[data-type="coverPage"] div:has(> h1)) {
  padding: 0.75rem 1rem 1rem !important;
}

/* A monster entry lays itself out for a two-column page: a wide stat block
   flows its own two internal columns, a column-size entry puts the block and
   its art side by side, and a wide entry floats its art beside the lore. At
   phone width each of those halves is a few words wide, and the ability table
   stacked "STR" one letter per line. Everything stacks here, overriding
   theme-base.css's more specific selectors. */
:deep(.sc-statblock--wide) {
  column-count: 1 !important;
}
:deep(.sc-statblock-entry-body) {
  grid-template-columns: 1fr !important;
}
:deep(.sc-statblock-entry--wide .sc-statblock-entry-aside:not(:has(.sc-entity-art))) {
  column-count: 1 !important;
}
:deep(.sc-statblock-entry--wide .sc-statblock-entry-aside .sc-entity-art) {
  float: none !important;
  max-width: 100% !important;
  margin: 0 auto 0.75rem !important;
}

/* Images: the editor's wrap/absolute layouts float or pin art against a wide
   page measure, which only crowds a single narrow column. Every image
   becomes a full-width block capped to a share of the viewport instead.
   `!important` because width/float/position are inline styles from
   ScriptoriumImage's own renderHTML. Placed art (#1175) is an image node the
   reader inserts after its block, so it takes this same rule. `[data-layout-mode]` is set only by
   that node — never by the cover's hand-built <img> tags in coverPage.ts —
   so the cover art above is untouched. */
:deep(img[data-layout-mode]) {
  float: none !important;
  position: static !important;
  width: 100% !important;
  height: auto !important;
  max-height: 60vh;
  object-fit: contain;
  margin: 1rem 0 !important;
}
:deep(.sc-img-wrap) {
  float: none !important;
  position: static !important;
  width: 100% !important;
  margin: 0 !important;
}
/* The theme caps a wrap image's wrapper at 50% of the (two-column-sized) page
   measure (.sc-theme .sc-img-wrap--wrapLeft/-wrapRight, theme-base.css) —
   needed there, wrong here where the wrapper IS the column. Unlike the
   properties above, max-width is never set inline (scriptoriumImage.ts only
   puts width inline), so this is a pure CSS-vs-CSS fight a more specific selector settles
   outright — three classes (.sc-theme + the base + the modifier) beats the
   theme rule's two, no !important needed now that the theme's own image
   rules have settled (#915 story 6 round 2). */
:deep(.sc-theme .sc-img-wrap.sc-img-wrap--wrapLeft),
:deep(.sc-theme .sc-img-wrap.sc-img-wrap--wrapRight) {
  max-width: 100%;
}

/* Tables scroll inside their own frame, never the page. @tiptap/extension-
   table already wraps every <table> in a `.tableWrapper` div, so no extra
   markup is needed to give it one. The theme's own `table { width: 100% }`
   is right for a page that never overflows sideways; here it would force a
   wide table's columns to cram into the screen instead of actually
   overflowing into the wrapper's scrollbar, so a narrow table still fills
   the column (min-width) while a wide one is free to grow past it (width). */
:deep(.tableWrapper) {
  overflow-x: auto;
  margin: 0.75rem 0;
}
/* No !important needed (#915 story 6 round 2): the theme's own rule is
   `.sc-theme table` (one class, one type — theme-base.css), and this
   selector is already more specific (the scope root plus two classes and a
   type) without reaching for it. */
:deep(.tableWrapper table) {
  width: auto;
  min-width: 100%;
}
/* The theme's base cell padding (0.6rem 1rem) is sized for a full page; the
   book's two-column flow tightens it, and a phone column is narrower still. */
:deep(.tableWrapper td),
:deep(.tableWrapper th) {
  padding: 0.35rem 0.5rem;
}
</style>
