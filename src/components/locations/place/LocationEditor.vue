<template>
  <div class="@container flex min-w-0 flex-col gap-3" :class="fullScreen ? 'px-4 pb-10' : ''">
    <!-- The phone's writing screen: Back, the name, Done. Everything saves itself, so both leave the same way. -->
    <div
      v-if="fullScreen && !isNew"
      class="sticky top-0 z-10 -mx-4 flex items-center gap-2 border-b border-border bg-background px-3 py-2"
      data-testid="writing-bar"
    >
      <AppButton variant="ghost" size="md" :icon="IconChevronLeft" label="Back" @click="onCancel" />
      <div class="min-w-0 flex-1 text-center">
        <p class="truncate text-label-lg font-semibold text-foreground">{{ name.trim() || "Unnamed Location" }}</p>
        <AutosaveStatus v-if="autosaveBar" :status="autosaveBar.status" :error="autosaveBar.error" :paused-label="autosaveBar.pausedLabel" />
      </div>
      <AppButton variant="primary" size="md" label="Done" @click="onCancel" />
    </div>

    <!-- Breadcrumb: full ancestor chain -->
    <div v-if="!fullScreen && (ancestors.length || isNew)" class="flex flex-wrap items-center gap-1 text-caption text-muted-foreground">
      <RouterLink to="/locations" class="transition-colors hover:text-foreground">Locations</RouterLink>
      <template v-for="anc in ancestors" :key="anc.id">
        <span class="opacity-40">/</span>
        <RouterLink :to="placeRoute(anc.id)" class="transition-colors hover:text-foreground">{{ anc.name }}</RouterLink>
      </template>
      <span class="opacity-40">/</span>
      <span class="text-foreground">{{ isNew ? "New Location" : props.location?.name }}</span>
    </div>

    <!-- Done (or Create) and the autosave line. Who sees the place is Reveal's alone (#958). -->
    <div v-if="!fullScreen || isNew" class="flex flex-wrap items-center gap-2">
      <template v-if="isNew">
        <AppButton variant="primary" size="md" :icon="IconSave" :label="saving ? 'Saving…' : 'Create'" :disabled="!name.trim() || saving" @click="save" />
        <AppButton variant="subtle" size="md" label="Cancel" @click="onCancel" />
      </template>
      <template v-else>
        <AppButton variant="primary" size="md" label="Done" @click="onCancel" />
        <AutosaveStatus v-if="autosaveBar" :status="autosaveBar.status" :error="autosaveBar.error" :paused-label="autosaveBar.pausedLabel" />
      </template>
      <!-- Only the floating card has a width to change. -->
      <AppButton
        v-if="inCard"
        variant="subtle"
        size="md"
        class="ml-auto max-lg:hidden"
        :icon="IconChevronRight"
        :label="ui.atlasWritingWide ? 'Narrower' : 'Wider'"
        @click="ui.atlasWritingWide = !ui.atlasWritingWide"
      />
    </div>
    <p v-if="saveError" class="text-body text-destructive">{{ saveError }}</p>

    <DraftConflictNotice :fields="conflictLabels" :on-discard="resetDraft" />

    <div class="flex flex-wrap items-start gap-3 @md:flex-nowrap">
      <AtlasPictureSquare :art="art" />
      <div class="flex min-w-0 flex-1 basis-48 flex-col gap-1.5">
        <label class="block">
          <span class="mb-1 block text-label-lg font-semibold text-muted-foreground">Name</span>
          <AppInput v-model="name" tone="card" size="body" block placeholder="Location name…" />
        </label>
        <div class="flex flex-wrap items-center gap-1.5">
          <AppSelect v-model="locationType" tone="card" size="sm" aria-label="Type">
            <option v-for="(label, value) in LOCATION_TYPE_LABELS" :key="value" :value="value">{{ label }}</option>
          </AppSelect>
          <AtlasPictureActions :art="art" change-label="Change picture" />
        </div>
      </div>
    </div>

    <TabBar :tabs="EDITOR_TABS" :model-value="tab" wrapper-class="w-full [&>button]:flex-1 [&>button]:justify-center" @update:model-value="tab = $event as EditorTab" />

    <!-- Both halves stay mounted (`v-show`): switching must not lose what is typed. -->
    <div v-show="tab === 'writing'" class="flex flex-col gap-3" data-testid="editor-writing">
      <div class="flex flex-col gap-1">
        <span class="text-label-lg font-semibold text-muted-foreground">Description</span>
        <RichTextEditor
          v-model="description"
          allow-secrets
          placeholder="Describe this location…"
          size="md"
          :ai-context="`location description: ${name || 'unnamed location'}`"
          :entity-mention-items="entityMentionItems"
        />
      </div>

      <!-- What players read once the place is revealed (Reveal decides whether they see it). -->
      <div class="flex flex-col gap-1">
        <span class="text-label-lg font-semibold text-muted-foreground">What players read</span>
        <AppInput v-model="playerSummary" tone="card" size="body" block placeholder="A short description players see when they discover this place…" />
        <p class="text-caption text-muted-foreground">Players always see this once the place is revealed.</p>
      </div>

      <!-- The card's own box; `/locations/new` has no place to note on, and the old Atlas mounts its own. -->
      <DmNoteBox v-if="inCard && props.location" type="location" :id="props.location.id" :label="props.location.name" />

      <div v-if="!isNew">
        <AppButton variant="destructive" size="sm" :icon="IconDelete" :label="deleting ? 'Deleting…' : 'Delete place'" :disabled="deleting" @click="remove" />
      </div>
    </div>

    <LocationEditorFacts v-show="tab === 'facts'" :draft="draft" :location="props.location" />

    <PaywallModal v-model="showPaywall" resource="locations" />
  </div>
</template>

<script setup lang="ts">
/**
 * The writing card (design 13, frame 04), also the form on `/locations/new`: the name, type and picture over two
 * halves, "Writing" and "Facts and links" (`LocationEditorFacts`). An existing place saves itself (#958).
 */
import { useConfirm } from "@/composables/useConfirm";
import { ref, toRefs, computed, watch, onBeforeUnmount } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { IconChevronLeft, IconChevronRight, IconDelete, IconSave } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import TabBar from "@/components/common/controls/TabBar.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import AtlasPictureActions from "@/components/locations/atlas/AtlasPictureActions.vue";
import AtlasPictureSquare from "@/components/locations/atlas/AtlasPictureSquare.vue";
import LocationEditorFacts from "@/components/locations/place/LocationEditorFacts.vue";
import { isQuotaExceeded } from "@/lib/quotaError";
import { useQuota } from "@/composables/billing/useQuota";
import { useAutosave } from "@/composables/useAutosave";
import { draftValueEqual, useRecordDraft } from "@/composables/useRecordDraft";
import { useEntityMentionItems } from "@/composables/notes/useEntityMentionItems";
import { usePlaceArt } from "@/composables/locations/usePlaceArt";
import {
  useAllLocations,
  useCreateLocation,
  useUpdateLocation,
  useDeleteLocation,
} from "@/composables/locations/useLocations";
import { LOCATION_TYPE_LABELS } from "@/types/location.types";
import type { Location, LocationSummary, LocationType } from "@/types/location.types";
import { markEdited, type AiProvenance } from "@/ai/provenance";
import { placeRoute } from "@/lib/locations/placeRoute";
import type { PlaceDraft } from "@/lib/locations/placeDraft";

const props = defineProps<{
  location: Location | null;
  parentId?: string | null;
  initialName?: string;
  /** A new place opens on this type (the Atlas slip's choice, `?type=`); an existing place keeps its own. */
  initialType?: LocationType;
  /** Mounted as the Atlas's details card, which can be widened and carries the DM note. */
  inCard?: boolean;
  /** The phone's writing screen (README: "writing is a full screen editor"): its own top row, Back, name, Done. */
  fullScreen?: boolean;
}>();

const { confirm } = useConfirm();
const router = useRouter();
const ui = useLocationsUiStore();
type EditorTab = "writing" | "facts";
const EDITOR_TABS = [
  { id: "writing", label: "Writing" },
  { id: "facts", label: "Facts and links" },
];
const tab = ref<EditorTab>("writing");

const route = useRoute();
/**
 * Done (existing place) and Cancel (new place). A place has one DM screen now,
 * the Atlas, so there is never a second page to fall back to. Editing an
 * existing place drops `edit` from the query and stays exactly where the Atlas
 * already had it selected; edits are already saved by then (pending ones are
 * flushed first). Creating one (this component's `isNew` mount, always at
 * `/locations/new`) has no place yet to select, so it goes to the parent it was
 * opened from, or the bare Atlas when there wasn't one.
 */
async function onCancel() {
  if (isNew.value) {
    const parent = route.query.parent;
    router.push(typeof parent === "string" ? placeRoute(parent) : "/locations");
    return;
  }
  if (autosave) {
    await autosave.saveNow();
    // Still dirty means nothing was written: autosave is paused on a blank name,
    // or the write failed. Leaving silently would drop those edits.
    if (autosave.dirty.value) {
      const reason = autosave.status.value === "paused"
        ? "A place needs a name before its edits can be saved."
        : "The last save failed.";
      const leave = await confirm(`${reason} Leave anyway and lose your unsaved edits?`, {
        title: "Unsaved edits",
        confirmLabel: "Leave",
      });
      if (!leave) return;
      autosave.reset();
    }
  }
  const { edit: _edit, ...rest } = route.query;
  router.push({ query: rest });
}

const isNew = computed(() => !props.location);

// ── All locations (the breadcrumb) ────────────────────────────────────────────
const { data: allLocations } = useAllLocations();

// ── Draft: every field this form owns (#958) ──────────────────────────────────
// What Details owns is the record: name, type, art, hierarchy, tags, era,
// ambient theme, scope, words and proprietor. The map, who sees the place and
// the wares belong to Build, Reveal and Overview, which save themselves; this
// form never reads or writes those columns, so a change made there while the
// form is open cannot be overwritten from stale props.
// ── Scope ──────────────────────────────────────────────────────────────────────
// Editing an existing location keeps its stored scope, including a stored
// null — which `props.location ? props.location.campaign_id : …` preserves.
// `props.location?.campaign_id ?? activeCampaignId.value` would be wrong: an
// existing global location's campaign_id is legitimately null, and `??`
// can't tell that apart from "no location yet", so it would silently
// re-scope the location into whichever campaign happens to be active next
// time someone opens and saves it. A new location (no props.location)
// defaults to the active campaign (#596) rather than "every campaign" — the
// null-means-global read path now actually surfaces the location again once
// the DM opts into it via CampaignScopeField, instead of silently hiding it
// (see fetchLocations/fetchAllLocations). No active campaign is a genuine
// "nothing to scope to yet" case.
const { activeCampaignId } = storeToRefs(useCampaignStore());

function placeToDraft(loc: Location | null): PlaceDraft {
  return {
    name: loc?.name ?? props.initialName ?? "",
    locationType: loc?.location_type ?? props.initialType ?? "other",
    description: loc?.description ?? "",
    playerSummary: loc?.player_summary ?? "",
    tags: loc?.tags ? [...loc.tags] : [],
    eraStart: loc?.era_start ?? null,
    eraEnd: loc?.era_end ?? null,
    audioTheme: loc?.audio_theme ?? null,
    climate: loc?.climate ?? null,
    terrain: loc?.terrain ?? null,
    nameCultureId: loc?.name_culture_id ?? null,
    selectedParentId: loc?.parent_id ?? props.parentId ?? null,
    imageUrl: loc?.image_url ?? null,
    npcOwnerId: loc?.npc_owner_id ?? "",
    relatedLocationIds: loc?.related_location_ids ? [...loc.related_location_ids] : [],
    campaignId: loc ? loc.campaign_id : activeCampaignId.value ?? null,
  };
}

// The place as the server last reported it: fresh data reaches every field the
// DM has not touched, and a save sends only the columns that changed (#946).
const { draft, changes, commit, reset: resetDraft, conflicts } = useRecordDraft({
  source: () => props.location,
  identity: (loc: Location) => loc.id,
  toDraft: placeToDraft,
});

const CONFLICT_LABELS: Record<keyof PlaceDraft, string> = {
  name: "Name",
  locationType: "Type",
  description: "Description",
  playerSummary: "Player summary",
  tags: "Tags",
  eraStart: "Era",
  eraEnd: "Era",
  audioTheme: "Ambient",
  climate: "Climate",
  terrain: "Terrain",
  nameCultureId: "Names",
  selectedParentId: "Parent",
  imageUrl: "Image",
  npcOwnerId: "Proprietor",
  relatedLocationIds: "Related places",
  campaignId: "Scope",
};
const conflictLabels = computed(() => [...new Set(conflicts.value.map((key) => CONFLICT_LABELS[key]))]);
const { name, locationType, description, playerSummary, selectedParentId, imageUrl } = toRefs(draft);

// Full ancestor chain for breadcrumb (root → … → direct parent).
// Loop extracted into a helper to keep `computed` single-return — oxlint's
// `vue/return-in-computed-property` rule reports a false positive when a while
// loop appears inside the getter body.
function buildAncestorChain(parentId: string | null | undefined, all: LocationSummary[]): LocationSummary[] {
  const chain: LocationSummary[] = [];
  if (!parentId) return chain;
  let current = all.find((l) => l.id === parentId);
  while (current && chain.length < 10) {
    chain.unshift(current);
    const nextId = current.parent_id;
    current = nextId ? all.find((l) => l.id === nextId) : undefined;
  }
  return chain;
}
const ancestors = computed(() =>
  buildAncestorChain(selectedParentId.value, allLocations.value ?? []),
);

const saving = ref(false);
const deleting = ref(false);
// The create path's error. An existing place reports through the autosave status.
const saveError = ref("");
// Every entry into a new location lands here — the Atlas button, the bottom
// nav, the dashboard's quick-create, "add a place inside" — and only the first
// of those checked the quota before navigating, so a DM at the free cap filled
// in a whole place and got the trigger's bare `quota_exceeded` on save. A cap
// must never read as a bug: say so on arrival, before any typing is wasted,
// and again on save for the race where the cap is reached in another tab.
const showPaywall = ref(false);
const { canCreate } = useQuota("locations");
watch(
  () => isNew.value && !canCreate.value,
  (atCap) => { if (atCap) showPaywall.value = true; },
  { immediate: true },
);

// The mention list is always the DM's: this editor is never mounted from /play — see NoteEditor.vue for the same call.
const { mentionItems: entityMentionItems } = useEntityMentionItems();

// ── CRUD ───────────────────────────────────────────────────────────────────────
const { mutateAsync: create } = useCreateLocation();
const { mutateAsync: update } = useUpdateLocation();
const { mutateAsync: del } = useDeleteLocation();

// ── Picture ────────────────────────────────────────────────────────────────
// A new picture goes into the draft, so autosave writes it like any field. One that arrives after the DM left
// this place (a long generation) is written to the row it was made for.
let alive = true;
onBeforeUnmount(() => {
  alive = false;
});
const art = usePlaceArt({
  location: () => props.location,
  imageUrl: () => imageUrl.value,
  name: () => name.value,
  type: () => locationType.value,
  description: () => description.value,
  save: (placeId, url) => {
    if (alive && placeId === (props.location?.id ?? null)) imageUrl.value = url;
    else if (placeId) void update({ id: placeId, update: { image_url: url } });
  },
});

/** The columns this form owns, and no others. */
function recordFields(d: PlaceDraft) {
  return {
    name: d.name.trim() || "Unnamed Location",
    location_type: d.locationType,
    description: d.description,
    tags: d.tags,
    era_start: d.eraStart,
    era_end: d.eraEnd,
    // Blank means "ask for nothing", which the column should say as null.
    audio_theme:
      d.audioTheme === null || d.audioTheme.trim() === "" ? null : d.audioTheme.trim(),
    climate: d.climate,
    terrain: d.terrain,
    name_culture_id: d.nameCultureId,
    parent_id: d.selectedParentId,
    image_url: d.imageUrl,
    player_summary: d.playerSummary || null,
    npc_owner_id: d.npcOwnerId || null,
    related_location_ids: d.relatedLocationIds,
    campaign_id: d.campaignId,
  };
}

// Material edit detection (#606): tags, sigil art, era bounds, ambient theme and
// hierarchy fields are excluded per the "moves/tags/image/visibility" carve-outs.
// Decided from the columns this save actually changes against the server copy,
// so another device's edit to the description is not mistaken for ours.
const MATERIAL_COLUMNS = ["name", "location_type", "description", "player_summary"] as const;

async function saveExisting(snapshot: PlaceDraft) {
  const loc = props.location!;
  const fields: Partial<ReturnType<typeof recordFields>> & { ai_provenance?: AiProvenance | null } =
    changes(recordFields);
  if (Object.keys(fields).length === 0) return;
  if (MATERIAL_COLUMNS.some((column) => column in fields)) {
    fields.ai_provenance = markEdited(loc.ai_provenance ?? null);
  }
  await update({ id: loc.id, update: fields });
  // Edits made while the request was in flight are not part of what was sent;
  // they stay unsaved until the refetch confirms the write.
  if (draftValueEqual(recordFields(draft), recordFields(snapshot))) commit();
}

const autosave = props.location
  ? useAutosave({
      draft,
      initial: () => placeToDraft(props.location),
      equal: draftValueEqual,
      save: saveExisting,
      canSave: () => !!draft.name.trim(),
      errorMessage: "Failed to save",
    })
  : null;

const autosaveBar = computed(() =>
  autosave
    ? {
        status: autosave.status.value,
        error: autosave.saveError.value,
        pausedLabel: "Autosave paused until the place has a name",
      }
    : undefined,
);

/** Creating a place: the explicit first save, then straight to the new place. */
async function save() {
  if (!name.value.trim()) return;
  saving.value = true;
  saveError.value = "";
  try {
    // A new place has no map, visibility or wares yet, and the insert type
    // requires those columns, so they are written once here at their empty
    // values. Build and Reveal own them from then on.
    const created = await create({
      ...recordFields(draft),
      ai_provenance: null,
      notes: null,
      map_url: null,
      map_pins: [],
      is_map_shared: false,
      is_battle_map: false,
      audience: "nobody",
      audience_members: [],
      is_description_shared: false,
      is_npcs_shared: false,
      is_inventory_shared: false,
      source_map_id: null,
      grid_calibration: null,
    });
    router.push(placeRoute(created.id));
  } catch (e: unknown) {
    if (isQuotaExceeded(e)) { showPaywall.value = true; return; }
    saveError.value = e instanceof Error ? e.message : "Failed to save";
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!props.location) return;
  if (deleting.value) return;
  if (
    !(await confirm(
      `Delete "${props.location.name}"? Sub-locations will also be deleted.`,
    ))
  )
    return;
  deleting.value = true;
  // Nothing pending may land on a row being deleted: the unmount flush that
  // follows the navigation would otherwise send an update for it.
  await autosave?.hold();
  try {
    const parentId = props.location.parent_id;
    await del(props.location.id);
    router.push(parentId ? placeRoute(parentId) : "/locations");
  } catch {
    // failure is surfaced to the user by the mutation's onError toast
    autosave?.release();
  } finally {
    deleting.value = false;
  }
}
</script>
