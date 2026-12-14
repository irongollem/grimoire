<template>
  <div class="flex flex-col gap-4">

    <!--
      Sigil + identity fields. Mirrors LocationEditor's mobile stack pattern
      so long proficiency lists don't push the page sideways on phones.
    -->
    <div class="flex flex-col gap-3 md:flex-row md:gap-5">
      <div class="w-full max-w-48 mx-auto md:mx-0 md:w-48 md:shrink-0">
        <ImageUpload
          :model-value="form.image_url"
          aspect="auto"
          placeholder="Portrait"
          bucket="background-images"
          @update:model-value="form.image_url = $event"
        />
      </div>

      <div class="flex-1 flex flex-col gap-3 min-w-0">
        <AppInput
          v-model="form.name"
          tone="card"
          size="heading"
          placeholder="Background name…"
        />

        <!-- Proficiency chips -->
        <label class="flex flex-col gap-1">
          <span class="text-label-lg font-semibold text-muted-foreground">Skill proficiencies</span>
          <TagInput v-model="form.skill_proficiencies" placeholder="Add a skill…" />
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-label-lg font-semibold text-muted-foreground">Tool proficiencies</span>
          <TagPickerInput v-model="form.tool_proficiencies" :groups="TOOL_PROFICIENCY_GROUPS" placeholder="Search tools…" />
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-label-lg font-semibold text-muted-foreground">Languages</span>
          <TagPickerInput v-model="form.languages" :groups="LANGUAGE_GROUPS" placeholder="Search languages…" />
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-label-lg font-semibold text-muted-foreground">Tags</span>
          <TagInput v-model="form.tags" placeholder="Add a tag…" />
        </label>
      </div>
    </div>

    <p v-if="featureRows.isError.value" class="text-destructive text-body">
      The background's feature could not be read, so it cannot be saved yet. Reload to try again.
    </p>
    <p v-if="saveError" class="text-destructive text-body">{{ saveError }}</p>

    <!-- Description -->
    <div class="flex flex-col gap-1">
      <span class="text-label-lg font-semibold text-muted-foreground">Description</span>
      <RichTextEditor
        v-model="form.description"
        placeholder="Describe the background's narrative hook…"
        size="md"
      />
    </div>

    <!-- Equipment -->
    <div class="flex flex-col gap-2">
      <span class="text-label-lg font-semibold text-muted-foreground">Starting equipment</span>
      <BackgroundLoadoutEditor v-model="firstLoadout" :label="form.equipment_grants?.b ? 'Choice A' : 'Items and coins'" />
      <BackgroundLoadoutEditor v-if="form.equipment_grants?.b" v-model="secondLoadout" label="Choice B" />
      <AppButton
        class="self-start"
        variant="subtle"
        size="sm"
        :label="form.equipment_grants?.b ? 'Remove choice B' : 'Offer another choice'"
        @click="toggleAlternative"
      />
      <p v-if="invalidChoice" class="text-caption text-ink-caution">Add an item or coins to each choice, or remove choice B.</p>
      <span class="text-caption text-muted-foreground">Equipment notes are shown to players. Only the items and coins above are granted.</span>
      <RichTextEditor
        v-model="form.equipment"
        placeholder="Describe keepsakes or other details…"
        size="sm"
      />
    </div>

    <!-- Feature: a feature row with the mechanics editor, like a species' trait; what it does in play is its effects. -->
    <div class="flex flex-col gap-2 rounded-lg border border-border bg-card/50 px-4 py-3">
      <SpeciesTraitSection v-model="featureList" label="Background feature" :max="1" :ruleset="featureRuleset" />
    </div>

    <!-- Origin feat (2024 PHB): a feat row, picked from the edition's origin feats. -->
    <OriginFeatPicker
      v-model="form.origin_feat"
      :ruleset="featureRuleset"
      :unresolved="background?.origin_feat_unresolved ?? null"
    />

    <!-- Ability score increase trio (2024 PHB) -->
    <div class="flex flex-col gap-2 rounded-lg border border-border bg-card/50 px-4 py-3">
      <span class="text-label-lg font-semibold text-muted-foreground">Ability score trio <span class="font-normal text-muted-foreground/60">(2024 PHB: optional, pick exactly 3)</span></span>
      <div class="flex flex-wrap gap-2">
        <AppButton
          v-for="key in ABILITY_SCORE_KEYS"
          :key="key"
          variant="subtle"
          size="sm"
          class="capitalize"
          :active="asiTrioSet.has(key)"
          :label="key"
          @click="toggleAsiTrioAbility(key)"
        />
      </div>
      <p
        class="text-caption italic"
        :class="isAsiTrioInvalid ? 'text-ink-caution ' : 'text-muted-foreground'"
      >
        {{ asiTrioSet.size === 0
          ? "No trio set; this background grants no 2024 ASI."
          : asiTrioSet.size === 3
            ? "Trio complete."
            : `${asiTrioSet.size} of 3 selected. Pick exactly 3 abilities or none.` }}
      </p>
    </div>

    <!-- Suggested characteristics -->
    <div class="flex flex-col gap-1">
      <span class="text-label-lg font-semibold text-muted-foreground">Suggested characteristics</span>
      <RichTextEditor
        v-model="form.suggested_characteristics"
        placeholder="Personality traits, ideals, bonds, and flaws to inspire players."
        size="md"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import ImageUpload from "@/components/common/media/ImageUpload.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import TagInput from "@/components/common/controls/TagInput.vue";
import TagPickerInput from "@/components/common/controls/TagPickerInput.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import SpeciesTraitSection from "@/components/species/SpeciesTraitSection.vue";
import BackgroundLoadoutEditor from "./BackgroundLoadoutEditor.vue";
import OriginFeatPicker from "@/components/backgrounds/OriginFeatPicker.vue";
import { TOOL_PROFICIENCY_GROUPS, LANGUAGE_GROUPS } from "@/lib/proficiency-lists";
import { useConfirm } from "@/composables/useConfirm";
import {
  useCreateBackground,
  useUpdateBackground,
  useDeleteBackground,
  useBackgroundFeatures,
} from "@/composables/rules/useBackgrounds";
import { provideRuleset, useRuleset } from "@/composables/rules/useRuleset";
import { checkMechanics } from "@/components/features/featureDraft";
import { traitDraftOf } from "@/rules/speciesTraits";
import type { AbilityScoreKey, Background, BackgroundFeatureDraft, BackgroundLoadout, BackgroundInsert } from "@/types/background.types";
import { ABILITY_SCORE_KEYS } from "@/types/background.types";
import { markEdited } from "@/ai/provenance";
import { deepEqual } from "@/lib/utils";

const props = defineProps<{
  background: Background | null;
}>();

const router = useRouter();
const { confirm } = useConfirm();

function blankForm(): BackgroundInsert {
  return {
    name: "",
    description: null,
    skill_proficiencies: [],
    tool_proficiencies: [],
    languages: [],
    equipment: null,
    equipment_grants: null,
    feature: null,
    asi_ability_trio: null,
    origin_feat: null,
    suggested_characteristics: null,
    tags: [],
    source: null,
    source_title: null,
    source_url: null,
    open5e_import: false,
    image_url: null,
    focal_point: null,
  };
}

/** The feature row loads by id (`loadFeatureDraft`); a new background starts with none. */
function fromBackground(b: Background): BackgroundInsert {
  const { id, user_id, created_at, updated_at, features, ...rest } = b;
  void id; void user_id; void created_at; void updated_at; void features;
  return { ...rest, feature: null };
}

const form = ref<BackgroundInsert>(props.background ? fromBackground(props.background) : blankForm());

const emptyLoadout = (): BackgroundLoadout => ({ items: [], coins: [] });
const empty = (loadout: BackgroundLoadout) => !loadout.items.length && !loadout.coins.length;
const firstLoadout = computed<BackgroundLoadout>({
  get: () => form.value.equipment_grants?.a ?? emptyLoadout(),
  set: (a) => {
    const b = form.value.equipment_grants?.b ?? null;
    form.value.equipment_grants = !b && empty(a) ? null : { a, b };
  },
});
const secondLoadout = computed<BackgroundLoadout>({
  get: () => form.value.equipment_grants?.b ?? emptyLoadout(),
  set: (b) => { form.value.equipment_grants = { a: firstLoadout.value, b }; },
});
const invalidChoice = computed(() => !!form.value.equipment_grants?.b && (empty(firstLoadout.value) || empty(secondLoadout.value)));
function toggleAlternative() {
  const a = firstLoadout.value;
  const b = form.value.equipment_grants?.b ? null : emptyLoadout();
  form.value.equipment_grants = !b && empty(a) ? null : { a, b };
}

// The background lists its feature by id, so the draft waits for the row. `loadedFeature` holds what it was when it
// arrived, which a save compares against to see whether the content changed (#606).
const featureRows = useBackgroundFeatures(() => (props.background ? [props.background] : []));
const loadedFor = ref<string | null>(null);
const loadedFeature = ref<BackgroundFeatureDraft | null>(null);
const featurePending = computed(() => !!props.background && loadedFor.value !== props.background.id);
function loadFeatureDraft() {
  const b = props.background;
  // A failed read is not "no feature": loading nothing would let the save delete the row the background lists.
  if (!b || loadedFor.value === b.id || featureRows.isPending.value || featureRows.isError.value) return;
  const row = featureRows.featureOf(b);
  form.value.feature = row ? traitDraftOf(row) : null;
  loadedFeature.value = form.value.feature ? JSON.parse(JSON.stringify(form.value.feature)) : null;
  loadedFor.value = b.id;
}
watch([() => props.background, featureRows.rowsById, featureRows.isPending, featureRows.isError], loadFeatureDraft);
loadFeatureDraft();

// Re-sync form when the parent's background prop changes (e.g. after save → refetch).
watch(
  () => props.background,
  (b) => {
    loadedFor.value = null;
    loadedFeature.value = null;
    form.value = b ? fromBackground(b) : blankForm();
    loadFeatureDraft();
  },
);

const { ruleset: tableRuleset } = useRuleset();
const featureRuleset = computed(() => props.background?.ruleset ?? tableRuleset.value);
provideRuleset(featureRuleset);
/** The section edits a list; a background has one feature, so the list holds zero or one draft. */
const featureList = computed<BackgroundFeatureDraft[]>({
  get: () => (form.value.feature ? [form.value.feature] : []),
  set: (list) => { form.value.feature = list[0] ?? null; },
});

const { mutateAsync: createBg } = useCreateBackground();
const { mutateAsync: updateBg } = useUpdateBackground();
const { mutateAsync: deleteBg } = useDeleteBackground();

const saving = ref(false);
const saveError = ref("");

// ── Ability score trio (2024 PHB) ───────────────────────────────────────────
const asiTrioSet = computed(() => new Set(form.value.asi_ability_trio ?? []));
// The DB CHECK requires asi_ability_trio null or exactly 3 entries — 1 or 2
// picked is a half-made state that would otherwise throw a raw Postgres error.
const isAsiTrioInvalid = computed(() => asiTrioSet.value.size > 0 && asiTrioSet.value.size < 3);

function toggleAsiTrioAbility(key: AbilityScoreKey) {
  const next = new Set(form.value.asi_ability_trio ?? []);
  if (next.has(key)) next.delete(key);
  else if (next.size < 3) next.add(key);
  else return; // already 3 picked — ignore until one is toggled off
  form.value.asi_ability_trio = next.size > 0 ? [...next] : null;
}

async function save() {
  if (!form.value.name.trim() || isAsiTrioInvalid.value || invalidChoice.value || featurePending.value) return;
  // A feature with a half-filled effect would be stored as the parser could read it; the editor shows what is wrong.
  const mechanicsErrors = form.value.feature ? checkMechanics(form.value.feature.mechanics).errors : [];
  if (mechanicsErrors.length > 0) {
    saveError.value = mechanicsErrors[0]!;
    return;
  }
  // A nameless feature is not saved as "no feature" (that would delete the row it was loaded from): name it or remove it.
  if (form.value.feature && !form.value.feature.name.trim()) {
    saveError.value = "Name the background feature, or remove it.";
    return;
  }
  saving.value = true;
  saveError.value = "";
  try {
    const feature = form.value.feature
      ? { ...form.value.feature, name: form.value.feature.name.trim(), mechanics: checkMechanics(form.value.feature.mechanics).mechanics }
      : null;
    const payload: BackgroundInsert = { ...form.value, feature };
    // Material edit detection (#606): tags, art and source are carve-outs.
    const prior = props.background;
    if (prior?.ai_provenance) {
      const f = payload;
      const contentChanged =
        f.name !== prior.name ||
        !deepEqual(f.description, prior.description) ||
        !deepEqual(f.skill_proficiencies, prior.skill_proficiencies) ||
        !deepEqual(f.tool_proficiencies, prior.tool_proficiencies) ||
        !deepEqual(f.languages, prior.languages) ||
        !deepEqual(f.equipment, prior.equipment) ||
        !deepEqual(f.equipment_grants, prior.equipment_grants) ||
        !deepEqual(f.feature, loadedFeature.value) ||
        !deepEqual(f.origin_feat, prior.origin_feat) ||
        !deepEqual(f.asi_ability_trio, prior.asi_ability_trio) ||
        !deepEqual(f.suggested_characteristics, prior.suggested_characteristics);
      if (contentChanged) f.ai_provenance = markEdited(prior.ai_provenance);
    }
    if (props.background) {
      await updateBg({ id: props.background.id, update: payload });
    } else {
      await createBg(payload);
    }
    router.push("/codex/backgrounds");
  } catch (e: unknown) {
    saveError.value = e instanceof Error ? e.message : "Failed to save";
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!props.background) return;
  const ok = await confirm(`Delete "${props.background.name}"? This cannot be undone.`);
  if (!ok) return;
  await deleteBg(props.background);
  router.push("/codex/backgrounds");
}

defineExpose({
  saving,
  canSave: computed(() => !saving.value && !featurePending.value && !!form.value.name.trim() && !isAsiTrioInvalid.value && !invalidChoice.value),
  save,
  remove,
})
</script>
