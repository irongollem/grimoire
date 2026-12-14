<template>
  <div class="max-w-xl space-y-6">
    <div v-if="heldStory" class="rounded-md border border-border bg-muted/30 px-4 py-3" role="status" data-testid="held-story">
      <p class="text-body text-foreground">Your story is waiting. Another import is still open: finish it first, and your story is filled in here next.</p>
      <p class="mt-1 text-caption text-muted-foreground">If you leave this page, press Turn this into my canon on the Familiar's card again.</p>
    </div>

    <LoadingSpinner v-if="isLoadingActive" />

    <!-- ── Review: hand off to the wizard entirely ─────────────────────────── -->
    <DocumentImportWizard
      v-else-if="reviewRow"
      :import-row="reviewRow"
      @finished="onWizardFinished"
    />

    <!-- ── Extracting: server-side progress, no action to offer ───────────── -->
    <template v-else-if="extractingRow">
      <div>
        <h3 class="text-heading-sm font-semibold text-foreground">Extracting…</h3>
        <p class="text-body text-muted-foreground italic mt-1">
          Reading "{{ extractingRow.display_name }}" ({{ pageLabel(extractingRow.page_count) }}).
        </p>
      </div>
      <LoadingSpinner message="This can take a minute. You can leave this tab; extraction keeps running." />
    </template>

    <!-- ── Pending: uploaded, not yet extracted ────────────────────────────── -->
    <template v-else-if="pendingRow">
      <div>
        <h3 class="text-heading-sm font-semibold text-foreground">Ready to extract</h3>
        <p class="text-body text-muted-foreground italic mt-1">
          "{{ pendingRow.display_name }}" is uploaded and waiting to be read.
        </p>
      </div>

      <div class="rounded-md border border-border bg-muted/30 px-4 py-3 space-y-2">
        <div class="flex items-center gap-2 text-body text-foreground">
          <component :is="sourceKindIcon(pendingRow.source_kind)" class="h-4 w-4 text-muted-foreground shrink-0" />
          <span>{{ pageLabel(pendingRow.page_count) }}</span>
        </div>
        <template v-if="costLoading">
          <p class="text-caption text-muted-foreground italic">Calculating cost…</p>
        </template>
        <template v-else-if="costErrored || !costEstimate">
          <p class="text-caption text-muted-foreground italic">Price unavailable</p>
        </template>
        <template v-else>
          <GenerationCostBadge :credits="costEstimate.totalCredits" />
          <p class="text-caption text-muted-foreground">
            {{ costEstimate.baseCredits }} base + {{ costEstimate.perPageCredits }} × {{ costEstimate.pageCount }} pages
          </p>
        </template>
      </div>

      <p v-if="pendingStartError" class="text-caption text-destructive">{{ pendingStartError }}</p>
      <p v-if="abandonError" class="text-caption text-destructive">{{ abandonError }}</p>

      <div class="flex justify-end gap-2 pt-2">
        <AppButton
          variant="destructive"
          size="md"
          label="Abandon"
          :icon="IconDelete"
          :disabled="abandonImport.isPending.value"
          @click="abandonPending(pendingRow)"
        />
        <AppButton
          variant="primary"
          size="md"
          label="Start extraction"
          :icon="IconGenerate"
          :loading="startExtraction.isPending.value"
          :disabled="!costEstimate"
          @click="onStartExtraction(pendingRow)"
        />
      </div>
    </template>

    <!-- ── Failed: local fallback, or (defensively) a live row ─────────────── -->
    <template v-else-if="failedView">
      <div>
        <h3 class="text-heading-sm font-semibold text-foreground">Import failed</h3>
        <p class="text-body text-muted-foreground italic mt-1">
          "{{ failedView.displayName }}" could not be extracted.
        </p>
      </div>
      <p class="text-caption text-destructive">{{ failedView.error }}</p>
      <p v-if="failedActionError" class="text-caption text-destructive">{{ failedActionError }}</p>
      <p v-if="!canRetryFailed" class="text-caption text-muted-foreground">
        This import has expired, so the uploaded document is no longer stored. Upload it again to retry.
      </p>
      <div class="flex justify-end gap-2 pt-2">
        <AppButton
          variant="destructive"
          size="md"
          label="Discard"
          :icon="IconDelete"
          :disabled="abandonImport.isPending.value || retryImport.isPending.value || startExtraction.isPending.value"
          @click="discardFailedImport(failedView)"
        />
        <AppButton
          v-if="canRetryFailed"
          variant="primary"
          size="md"
          label="Retry extraction"
          :icon="IconRefresh"
          :loading="retryImport.isPending.value || startExtraction.isPending.value"
          :disabled="abandonImport.isPending.value"
          @click="retryFailedImport(failedView)"
        />
      </div>
    </template>

    <!-- ── Complete: local fallback, or (defensively) a live row ───────────── -->
    <template v-else-if="completeView">
      <div>
        <h3 class="text-heading-sm font-semibold text-foreground">Import complete</h3>
        <p class="text-body text-muted-foreground italic mt-1">
          "{{ completeView.displayName }}" has been added to your campaign.
        </p>
      </div>
      <div v-if="hasImportedCounts(completeView)" class="rounded-md border border-border bg-muted/30 px-4 py-3">
        <div class="grid grid-cols-2 gap-x-6 gap-y-0.5">
          <template v-for="kind in IMPORT_ENTITY_KINDS" :key="kind">
            <template v-if="(completeView.importedCounts?.[kind] ?? 0) > 0">
              <span class="text-caption text-muted-foreground">{{ KIND_LABELS[kind] }}</span>
              <span class="text-label-lg font-semibold text-foreground text-right">
                {{ completeView.importedCounts?.[kind] }}
              </span>
            </template>
          </template>
        </div>
      </div>
      <div class="flex justify-end pt-2">
        <AppButton variant="primary" size="md" label="Start a new import" :icon="IconRefresh" @click="startNewImport" />
      </div>
    </template>

    <!-- ── Upload / paste step ──────────────────────────────────────────────── -->
    <template v-else>
      <div>
        <h3 class="text-heading-sm font-semibold text-foreground">Document Import</h3>
        <p class="text-body text-muted-foreground italic mt-1">
          Import from a PDF, page photos, pasted text, a book from your Scriptorium, or a wiki export.
        </p>
      </div>

      <p v-if="sourceMode !== 'archive'" class="text-caption text-muted-foreground">
        <template v-if="isPro">Pro plan: up to {{ PRO_PAGE_LIMIT }} pages per import.</template>
        <template v-else>Free plan: up to {{ FREE_PAGE_LIMIT }} pages per import; Pro raises this to {{ PRO_PAGE_LIMIT }}.</template>
      </p>

      <SegmentedControl v-if="aiEnabled" v-model="sourceMode" :options="SOURCE_MODE_OPTIONS" />
      <p v-else class="text-caption text-muted-foreground">
        Importing from a PDF, page photos or pasted text uses AI, which is off for this campaign. A wiki export is read without it.
      </p>

      <DocumentImportPasteStep v-if="sourceMode === 'paste'" />
      <DocumentImportBookStep v-else-if="sourceMode === 'book'" />
      <ArchiveImportPanel v-else-if="sourceMode === 'archive'" :import-row="archiveRow" />
      <template v-else>
        <div>
          <AppButton
            variant="outline"
            size="md"
            :label="selectedFiles.length ? 'Choose different files' : 'Choose a PDF or photos'"
            :icon="IconUpload"
            @click="openFilePicker"
          />
          <input
            ref="fileInputRef"
            type="file"
            multiple
            :accept="ACCEPTED_MIME_TYPES.join(',')"
            class="hidden"
            @change="onFilesPicked"
          />
        </div>

        <!-- Selected files -->
        <div v-if="selectedFiles.length" class="rounded-md border border-border divide-y divide-border">
          <div
            v-for="(file, index) in selectedFiles"
            :key="`${file.name}-${index}`"
            class="flex items-center gap-2 px-3 py-2"
          >
            <component
              :is="file.type === 'application/pdf' ? IconDocument : IconImages"
              class="h-4 w-4 text-muted-foreground shrink-0"
            />
            <span class="text-body text-foreground truncate flex-1">{{ file.name }}</span>
            <span class="text-caption text-muted-foreground shrink-0">{{ formatBytes(file.size) }}</span>
            <AppButton variant="ghost" size="icon-xs" :icon="IconClose" aria-label="Remove file" @click="removeFile(index)" />
          </div>
        </div>

        <!-- Count / cost / caps -->
        <template v-if="counting">
          <p class="text-caption text-muted-foreground italic">Reading document…</p>
        </template>
        <template v-else-if="countResult && !countResult.ok">
          <p class="text-caption text-destructive">{{ countResult.message }}</p>
        </template>
        <ProFeatureGate v-else-if="pageCapUpsell" :message="pageCapUpsell.message" />
        <p v-else-if="validationFailure" class="text-caption text-destructive">{{ validationFailure.message }}</p>
        <div v-else-if="countResult?.ok" class="rounded-md border border-border bg-muted/30 px-4 py-3 space-y-2">
          <p class="text-body text-foreground">{{ pageLabel(countResult.pageCount) }}</p>
          <template v-if="costLoading">
            <p class="text-caption text-muted-foreground italic">Calculating cost…</p>
          </template>
          <template v-else-if="costErrored || !costEstimate">
            <p class="text-caption text-muted-foreground italic">Price unavailable</p>
          </template>
          <template v-else>
            <GenerationCostBadge :credits="costEstimate.totalCredits" />
            <p class="text-caption text-muted-foreground">
              {{ costEstimate.baseCredits }} base + {{ costEstimate.perPageCredits }} × {{ costEstimate.pageCount }} pages
            </p>
          </template>
        </div>

        <!-- Display name -->
        <div>
          <label class="block text-eyebrow font-semibold text-muted-foreground mb-1">Name *</label>
          <AppInput v-model="displayName" tone="muted" size="body" placeholder="e.g. Chapter 3 notes" />
        </div>

        <!-- Rights attestation -->
        <AppCheckbox v-model="rightsAttested" size="md" label="I have the right to use this material." />
        <AppCheckbox v-model="ownWriting" size="md" label="This is my own writing" />
        <p class="-mt-2 text-caption text-muted-foreground">
          Kept word for word. Leave it off for a published book: its scenes are put in other words, in full.
        </p>

        <p v-if="uploadError" class="text-caption text-destructive">{{ uploadError }}</p>

        <div class="flex justify-end pt-2">
          <AppButton
            variant="primary"
            size="md"
            label="Upload"
            :icon="IconUpload"
            :loading="createImport.isPending.value"
            :disabled="!canSubmitUpload"
            @click="submitUpload"
          />
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * Document importer (#353, chunk 3) — the whole pre-review surface.
 *
 * A DM picks a PDF or a batch of page photos, sees the page count, the credit
 * cost and their plan's page cap before committing to anything, ticks a rights
 * attestation, uploads, starts extraction, and watches it run. Once the row
 * lands on `review`, this hands off entirely to `DocumentImportWizard` (a
 * sibling component, owned and built elsewhere) and gets out of the way.
 *
 * ── How the two terminal states are observed ────────────────────────────────
 *
 * `failed` is read off the row. `useActiveDocumentImport()` includes it in
 * `ACTIVE_STATUSES` (widened by migration 20260824224729) specifically so this
 * component can explain a failure that outlives the session: an extraction that
 * fails may already have spent credits, but the extractor retains the uploaded
 * document so the DM can retry without uploading it again. A returning DM must
 * therefore see the failed row and its `document_imports.error`, not a blank
 * upload form.
 *
 * `complete` is NOT in that list, on purpose — a finished import has nothing to
 * resume and nothing to explain, and including it would let a success block the
 * next import until it was dismissed by hand. So the row does stop being
 * returned once it completes.
 *
 * `localOutcome` therefore covers completion reported by the wizard and the
 * defensive case where a row disappears while extraction is in flight. The
 * `failedView` / `completeView` computeds check the live row first.
 *
 * ── A fourth source, read without AI (#932) ─────────────────────────────────
 *
 * "Wiki export" is a third picker option whose whole flow (pick, sort, review,
 * result) is `ArchiveImportPanel`. This file only decides when to show it: its
 * row, once the DM leaves the sort step, is `source_kind: 'archive'` in `review`,
 * which the AI wizard must never receive, so `reviewRow` excludes it and
 * `archiveRow` carries it to the panel instead.
 *
 * ── File size (#829) ─────────────────────────────────────────────────────
 *
 * This file was already past the 600-line soft cap before the "paste text"
 * source was added, so per CLAUDE.md that addition's own substance had to be
 * split out rather than inlined here — see `DocumentImportPasteStep.vue`,
 * which owns the paste editor, its count/cost/validation, and its own
 * name/rights/submit footer entirely. What's left in *this* file for that
 * feature is only the source picker (`SegmentedControl` + `sourceMode`) and
 * a one-line icon lookup for a row's `source_kind` — wiring, not a feature,
 * and inlining that sliver would not have made the split real. The
 * remaining overage is five other already-cohesive states of one state
 * machine (pending/extracting/failed/complete/upload); breaking those apart
 * further would trade this file's length for prop/emit plumbing between
 * pieces that all read the same `activeImport` row, which is a worse trade.
 */
import { computed, ref, watch } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import {
  IconArchive,
  IconClipboard,
  IconScriptorium,
  IconClose,
  IconDelete,
  IconDocument,
  IconGenerate,
  IconImages,
  IconRefresh,
  IconUpload,
} from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import GenerationCostBadge from "@/components/common/ai/GenerationCostBadge.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import ProFeatureGate from "@/components/billing/ProFeatureGate.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import DocumentImportWizard from "@/components/campaign/DocumentImportWizard.vue";
import DocumentImportPasteStep from "@/components/campaign/DocumentImportPasteStep.vue";
import DocumentImportBookStep from "@/components/campaign/DocumentImportBookStep.vue";
import ArchiveImportPanel from "@/components/campaign/ArchiveImportPanel.vue";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { useSubscription } from "@/composables/billing/useSubscription";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import {
  useActiveDocumentImport,
  useCreateDocumentImport,
  useStartExtraction,
  useRetryDocumentImport,
  useImportCost,
  useAbandonDocumentImport,
} from "@/composables/campaign/useDocumentImport";
import { useHeldStory } from "@/composables/ask/useHeldStory";
import { countPages, type PageCountResult } from "@/lib/documentImport/pageCount";
import {
  validateUpload,
  ACCEPTED_MIME_TYPES,
  FREE_PAGE_LIMIT,
  PRO_PAGE_LIMIT,
  type UploadValidationResult,
} from "@/lib/documentImport/limits";
import {
  IMPORT_ENTITY_KINDS,
  isArchiveImport,
  type AiDocumentImport,
  type DocumentImport,
  type DocumentImportSourceKind,
  type ImportEntityKind,
} from "@/types/documentImport.types";

const KIND_LABELS: Record<ImportEntityKind, string> = {
  monsters: "Monsters",
  npcs: "NPCs",
  locations: "Locations",
  items: "Items",
  spells: "Spells",
  quests: "Quests",
  factions: "Factions",
  deities: "Deities",
  canon: "Canon",
  encounters: "Encounters",
};

function pageLabel(count: number): string {
  return `${count} ${count === 1 ? "page" : "pages"}`;
}

function formatBytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function sourceKindIcon(kind: DocumentImportSourceKind) {
  if (kind === "text") return IconClipboard;
  if (kind === "archive") return IconArchive;
  if (kind === "pdf") return IconDocument;
  return IconImages;
}

const { confirm } = useConfirm();
const toast = useToast();
const { isPro } = useSubscription();
const { requireCredits } = useOutOfCredits();

// ── The active row, and the terminal-state fallback ──────────────────────────

const activeImportQuery = useActiveDocumentImport();
const activeImport = computed(() => activeImportQuery.data.value ?? null);
const isLoadingActive = activeImportQuery.isPending;

const pendingRow = computed(() => (activeImport.value?.status === "pending" ? activeImport.value : null));
const extractingRow = computed(() => (activeImport.value?.status === "extracting" ? activeImport.value : null));
// A wiki export (#932) in review is the archive panel's, never the AI wizard's: the wizard refuses a row
// without AI provenance and an archive row has none by design.
const reviewRow = computed<AiDocumentImport | null>(() => {
  const row = activeImport.value;
  return row?.status === "review" && !isArchiveImport(row) ? row : null;
});
const archiveRow = computed(() => {
  const row = activeImport.value;
  return row?.status === "review" && isArchiveImport(row) ? row : null;
});

type LocalOutcome =
  | { kind: "failed"; id: string; sourcePaths: string[]; displayName: string; error: string }
  | { kind: "complete"; displayName: string; importedCounts?: Partial<Record<ImportEntityKind, number>> };

const localOutcome = ref<LocalOutcome | null>(null);
/** Set while a `Start extraction` attempt is in flight or has just failed but
 *  left the row resumable (`pending`) — see `onStartExtraction`. */
const pendingStartError = ref<string | null>(null);

const failedView = computed(() => {
  const row = activeImport.value;
  if (row?.status === "failed") {
    return {
      kind: "failed" as const,
      id: row.id,
      sourcePaths: row.source_paths,
      displayName: row.display_name,
      error: row.error ?? "The extraction failed.",
    };
  }
  return localOutcome.value?.kind === "failed" ? localOutcome.value : null;
});

/**
 * A failed import keeps its uploaded document precisely so the DM can retry
 * without paying to upload it again — but only until it expires, when the
 * sweep in `import-extract` (#769) collects the source. Past that the row is
 * still here to explain what happened; the document behind it may not be, so
 * offering Retry would fail on a missing object.
 *
 * The local fallback has no row to read an expiry from, and it describes a
 * failure that happened seconds ago, so its source is by definition still
 * there — hence the default of true rather than false.
 */
const canRetryFailed = computed(() => {
  const row = activeImport.value;
  if (row?.status !== "failed") return true;
  return new Date(row.expires_at).getTime() > Date.now();
});

const completeView = computed(() => {
  const row = activeImport.value;
  if (row?.status === "complete" && !isArchiveImport(row)) {
    return { kind: "complete" as const, displayName: row.display_name, importedCounts: row.imported_counts };
  }
  return localOutcome.value?.kind === "complete" ? localOutcome.value : null;
});

function hasImportedCounts(view: { importedCounts?: Partial<Record<ImportEntityKind, number>> }): boolean {
  return IMPORT_ENTITY_KINDS.some((kind) => (view.importedCounts?.[kind] ?? 0) > 0);
}

// A row landing on `pending` (still resumable) or any other non-terminal
// status is the freshest truth there is — drop any stale local fallback.
// A row disappearing right after we last saw it `extracting`, or right after
// a `Start extraction` attempt we made ourselves failed, is read as a
// terminal failure — the only two ways a row can vanish from this query once
// it existed (the third, an abandon *we* triggered, never sets
// `pendingStartError` and is handled by its own callers clearing state).
watch(activeImport, (next, prev) => {
  if (next) {
    localOutcome.value = null;
    if (next.status !== "pending") pendingStartError.value = null;
    return;
  }
  if (prev && (prev.status === "extracting" || pendingStartError.value)) {
    localOutcome.value = {
      kind: "failed",
      id: prev.id,
      sourcePaths: prev.source_paths,
      displayName: prev.display_name,
      error: pendingStartError.value ?? "The extraction did not complete.",
    };
  }
  pendingStartError.value = null;
});

// ── Cost preview — shared by the upload step's estimate and the pending row's
// confirmed cost, so both read off the exact same query. ─────────────────────

const currentPageCount = computed<number>(() => {
  if (pendingRow.value) return pendingRow.value.page_count;
  // A failed import's retry re-runs the extraction and is charged again.
  if (activeImport.value?.status === "failed") return activeImport.value.page_count;
  return countResult.value?.ok ? countResult.value.pageCount : 0;
});
const { estimate: costEstimate, isLoading: costLoading, isError: costErrored } = useImportCost(currentPageCount);

// ── Source picker (#829) — upload vs. paste ──────────────────────────────────
// The paste mode's own state, editor, and submit flow live entirely in
// DocumentImportPasteStep.vue (see that file's header for why it's a sibling
// component rather than a branch inlined here); this tab owns only which of
// the two is showing.

type ImportSourceMode = "upload" | "paste" | "book" | "archive";
// Upload and paste are AI extraction; a wiki export is not (#932). With the
// campaign's AI off only the wiki export is offered, so the tab stays useful
// instead of disappearing.
const campaignStore = useCampaignStore();
const aiEnabled = computed(() => campaignStore.isAiEnabled);
const sourceMode = ref<ImportSourceMode>(campaignStore.isAiEnabled ? "upload" : "archive");
const SOURCE_MODE_OPTIONS = computed<SegmentedOption<ImportSourceMode>[]>(() => [
  ...(aiEnabled.value
    ? [
        { value: "upload" as const, label: "Upload", icon: IconUpload },
        { value: "paste" as const, label: "Paste text", icon: IconClipboard },
        { value: "book" as const, label: "A book", icon: IconScriptorium },
      ]
    : []),
  { value: "archive", label: "Wiki export", icon: IconArchive },
]);
watch(aiEnabled, (on) => {
  if (!on) sourceMode.value = "archive";
});

// The Familiar's interview (#1282) leaves the written-up story for the paste step: it is shown there, not on the source
// the DM last used, and held while another import is on screen. Before the wiki-export rule below, which an interrupted
// import's review outranks.
const { held: heldStory } = useHeldStory(
  () => (reviewRow.value ?? archiveRow.value ?? extractingRow.value ?? pendingRow.value ?? failedView.value ?? completeView.value) !== null,
  () => {
    if (aiEnabled.value) sourceMode.value = "paste";
  },
);

// An interrupted wiki import (a row in review after a reload) is only ever resolved on its own source.
watch(
  archiveRow,
  (row) => {
    if (row) sourceMode.value = "archive";
  },
  { immediate: true },
);

// ── Upload step: file selection ───────────────────────────────────────────────

const fileInputRef = ref<HTMLInputElement | null>(null);
const selectedFiles = ref<File[]>([]);
const countResult = ref<PageCountResult | null>(null);
const counting = ref(false);
const displayName = ref("");
const rightsAttested = ref(false);
const ownWriting = ref(false);
const uploadError = ref<string | null>(null);

function openFilePicker() {
  fileInputRef.value?.click();
}

function suggestDisplayName(files: File[]): string {
  if (files.length === 1 && files[0].type === "application/pdf") {
    return files[0].name.replace(/\.pdf$/i, "");
  }
  return `${files.length} page photo${files.length === 1 ? "" : "s"}`;
}

function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = ""; // allow re-picking the same selection
  if (!files.length) return;
  selectedFiles.value = files;
  if (!displayName.value.trim()) displayName.value = suggestDisplayName(files);
}

function removeFile(index: number) {
  selectedFiles.value = selectedFiles.value.filter((_, i) => i !== index);
}

watch(selectedFiles, async (files) => {
  countResult.value = null;
  uploadError.value = null;
  if (!files.length) return;
  counting.value = true;
  try {
    countResult.value = await countPages(files);
  } finally {
    counting.value = false;
  }
});

const perFileValidation = computed<UploadValidationResult | null>(() => {
  if (!countResult.value?.ok) return null;
  const pageCount = countResult.value.pageCount;
  // Deliberately per file only. The aggregate cap is checked in
  // `useCreateDocumentImport`, *after* `downscalePagePhoto` has run — measuring
  // the camera originals here would reject batches that fit comfortably once
  // reduced, which at 2–5 MB a photo is most of them.
  for (const file of selectedFiles.value) {
    const result = validateUpload({ pageCount, byteSize: file.size, mimeType: file.type, isPro: isPro.value });
    if (!result.ok) return result;
  }
  return { ok: true };
});

const validationFailure = computed(() =>
  perFileValidation.value && !perFileValidation.value.ok ? perFileValidation.value : null,
);

const pageCapUpsell = computed(() =>
  validationFailure.value?.reason === "too_many_pages" && !isPro.value ? validationFailure.value : null,
);

const canSubmitUpload = computed(
  () =>
    countResult.value?.ok === true &&
    perFileValidation.value?.ok === true &&
    rightsAttested.value &&
    displayName.value.trim().length > 0 &&
    !createImport.isPending.value,
);

// ── Mutations ──────────────────────────────────────────────────────────────

const createImport = useCreateDocumentImport();
const startExtraction = useStartExtraction();
const retryImport = useRetryDocumentImport();
const abandonImport = useAbandonDocumentImport();

function resetUploadForm() {
  selectedFiles.value = [];
  countResult.value = null;
  displayName.value = "";
  rightsAttested.value = false;
  ownWriting.value = false;
  uploadError.value = null;
}

async function submitUpload() {
  if (!countResult.value?.ok) return;
  uploadError.value = null;
  try {
    await createImport.mutateAsync({
      files: selectedFiles.value,
      sourceKind: countResult.value.kind,
      displayName: displayName.value.trim(),
      pageCount: countResult.value.pageCount,
      rightsAttested: rightsAttested.value,
      ownWriting: ownWriting.value,
    });
    resetUploadForm();
  } catch (err) {
    uploadError.value = toast.fromError(err, "Could not start the import.");
  }
}

async function onStartExtraction(row: DocumentImport) {
  if (!costEstimate.value || !(await requireCredits(costEstimate.value.totalCredits))) return;
  pendingStartError.value = null;
  try {
    const outcome = await startExtraction.mutateAsync(row.id);
    if (outcome.warning) toast.info(outcome.warning, 8000);
  } catch (err) {
    // Left for the `activeImport` watcher above to interpret: if the row is
    // still `pending` after this settles, it stays visible as an inline retry
    // here; if the row is gone, the watcher promotes this into `localOutcome`.
    pendingStartError.value = toast.fromError(err, "Extraction failed.");
  }
}

async function abandonPending(row: DocumentImport) {
  const ok = await confirm("Abandon this import? The uploaded document will be deleted.", {
    title: "Abandon import",
    confirmLabel: "Abandon",
    danger: true,
  });
  if (!ok) return;
  abandonError.value = null;
  try {
    await abandonImport.mutateAsync({ id: row.id, source_paths: row.source_paths });
  } catch (err) {
    abandonError.value = toast.fromError(err, "Could not abandon the import.");
  }
}

const abandonError = ref<string | null>(null);
const failedActionError = ref<string | null>(null);

async function retryFailedImport(view: { id: string }) {
  if (!costEstimate.value || !(await requireCredits(costEstimate.value.totalCredits))) return;
  failedActionError.value = null;
  pendingStartError.value = null;
  try {
    const row = await retryImport.mutateAsync(view.id);
    const outcome = await startExtraction.mutateAsync(row.id);
    if (outcome.warning) toast.info(outcome.warning, 8000);
  } catch (err) {
    const message = toast.fromError(err, "Could not retry the extraction.");
    failedActionError.value = message;
    pendingStartError.value = message;
  }
}

async function discardFailedImport(view: { id: string; sourcePaths: string[] }) {
  const ok = await confirm("Discard this failed import? You'll need to upload the document again.", {
    title: "Discard import",
    confirmLabel: "Discard",
    danger: true,
  });
  if (!ok) return;
  failedActionError.value = null;
  try {
    await abandonImport.mutateAsync({ id: view.id, source_paths: view.sourcePaths });
    localOutcome.value = null;
  } catch (err) {
    failedActionError.value = toast.fromError(err, "Could not discard the import.");
  }
}

function onWizardFinished() {
  const row = reviewRow.value;
  localOutcome.value = {
    kind: "complete",
    displayName: row?.display_name ?? "Import",
    importedCounts: row?.imported_counts,
  };
}

function startNewImport() {
  localOutcome.value = null;
  resetUploadForm();
}
</script>
