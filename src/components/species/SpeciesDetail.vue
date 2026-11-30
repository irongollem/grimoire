<template>
  <div class="flex flex-col gap-5">
    <!-- Name input -->
    <label>
      <span class="sr-only">Species name</span>
      <AppInput
        v-model="form.name"
        tone="card"
        size="lg"
        placeholder="Species name…"
        class="font-bold"
      />
    </label>

    <p v-if="saveError" class="text-destructive text-body">{{ saveError }}</p>

    <!-- Two-column: portrait sidebar + details -->
    <div class="grid grid-cols-1 lg:grid-cols-[13.75rem_1fr] gap-6">
      <!-- Left: Portrait -->
      <div class="space-y-4">
        <EntityImageBlock
          :model-value="form.image_url || null"
          :focal-point="form.focal_point"
          show-focal-point
          bucket="species-images"
          ai-kind="species"
          :ai-target-id="props.species?.id"
          :ai-context="aiContext"
          @update:model-value="form.image_url = $event ?? ''"
          @update:focal-point="form.focal_point = $event"
        />

        <!-- Tags -->
        <div>
          <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">
            TAGS
          </label>
          <TagInput v-model="form.tags" placeholder="humanoid, fey, undead…" />
        </div>

        <!-- Shapeshifter flag -->
        <AppCheckbox
          v-model="form.is_shapeshifter"
          label="Shapeshifter (player can polymorph)"
          label-tone="muted"
            label-class="italic"
        />

        <!-- Scope -->
        <CampaignScopeField v-model="form.campaign_id" />
      </div>

      <!-- Right: Fields -->
      <fieldset class="space-y-5 min-w-0">
        <!-- Size + Source row -->
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">SIZE</label>
            <AppSelect v-model="form.size" size="body">
              <option value="">None</option>
              <option v-for="sz in SIZES" :key="sz" :value="sz" class="capitalize">{{ sz }}</option>
            </AppSelect>
          </div>
          <div>
            <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">SOURCE</label>
            <AppInput
              v-model="form.source"
              tone="card"
              size="body"
              placeholder="PHB 2024, Homebrew…"
            />
          </div>
        </div>

        <!-- Avg Height + Weight row -->
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">AVG. HEIGHT</label>
            <AppInput
              v-model="form.avg_height"
              tone="card"
              size="body"
              placeholder="e.g. 5 ft 9 in (175 cm)…"
            />
          </div>
          <div>
            <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">AVG. WEIGHT</label>
            <AppInput
              v-model="form.avg_weight"
              tone="card"
              size="body"
              placeholder="e.g. 165 lbs (75 kg)…"
            />
          </div>
        </div>

        <!-- Speed -->
        <div>
          <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">SPEED (ft)</label>
          <div class="grid grid-cols-3 sm:grid-cols-5 gap-2">
            <div v-for="type in SPEED_TYPES" :key="type">
              <label class="block text-caption text-muted-foreground mb-0.5 capitalize">{{ type }}</label>
              <AppInput
                v-model.number="speedFields[type]"
                type="number"
                min="0"
                step="5"
                tone="card"
                size="body"
                :placeholder="type === 'walk' ? (walkFromSubrace ? 'Set by subrace' : '30') : '—'"
              />
            </div>
          </div>
          <p v-if="!hasWalkSpeed" class="text-destructive text-caption mt-1.5">{{ WALK_SPEED_MESSAGE }}</p>
        </div>

        <!-- Ability Score Increases -->
        <div>
          <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">ABILITY SCORE INCREASES</label>
          <AppInput
            v-model="form.asiDescription"
            tone="card"
            size="body"
            placeholder="e.g. +2 STR, +1 to any ability score of your choice…"
          />
        </div>

        <!-- Languages -->
        <div>
          <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">LANGUAGES</label>
          <TagInput v-model="form.languages" placeholder="Common, Elvish…" />
        </div>

        <!-- Description -->
        <div>
          <label class="block text-label-lg font-semibold text-muted-foreground mb-1.5">DESCRIPTION</label>
          <RichTextEditor v-model="form.description" placeholder="Describe this species…" />
        </div>

        <!-- Traits -->
        <SpeciesTraitSection v-model="form.traits" label="Racial Trait" :ruleset="traitRuleset" />

        <!-- Subraces -->
        <div>
          <p class="text-label-lg font-semibold text-muted-foreground mb-2">SUBRACES / LINEAGES</p>
          <div
            v-for="(sub, i) in form.subraces"
            :key="i"
            class="rounded-md border border-border p-4 mb-3 space-y-3"
          >
            <div class="flex items-center gap-2">
              <AppInput
                v-model="sub.name"
                tone="muted"
                size="lg"
                placeholder="Subrace name…"
                class="flex-1 font-semibold"
              />
              <AppButton variant="ghost" size="inline-xs" label="✕" class="shrink-0" @click="removeSubrace(i)" />
            </div>
            <label class="block">
              <span class="text-label font-semibold text-muted-foreground">ABILITY BONUS</span>
              <AppInput
                v-model="sub.asiText"
                tone="muted"
                size="body"
                placeholder="e.g. CHA +1 or +1 Charisma"
                class="mt-1"
              />
            </label>
            <RichTextEditor v-model="sub.description" placeholder="Subrace description…" />
            <SpeciesSubraceFields v-model="form.subraces[i]" />
            <SpeciesTraitSection v-model="sub.traits" label="Subrace Trait" :ruleset="traitRuleset" />
          </div>
          <AppButton variant="link" size="inline-xs" label="+ Add Subrace" @click="addSubrace" />
        </div>

        <!-- Spell Grants -->
        <SpeciesSpellGrants
          :grants="form.grantedSpells"
          :subrace-names="form.subraces.map((sr) => sr.name)"
          @add="form.grantedSpells.push($event)"
          @remove="form.grantedSpells.splice($event, 1)"
        />
      </fieldset>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch, computed } from "vue";
import { storeToRefs } from "pinia";
import { buildEntityContext, toPlainText } from "@/ai/utils";
import { useRouter } from "vue-router";
import { useCreateSpecies, useUpdateSpecies, useDeleteSpecies } from "@/composables/rules/useSpecies";
import { useConfirm } from "@/composables/useConfirm";
import { useCampaignStore } from "@/stores/campaign";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import EntityImageBlock from "@/components/common/entity/EntityImageBlock.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import CampaignScopeField from "@/components/common/entity/CampaignScopeField.vue";
import TagInput from "@/components/common/controls/TagInput.vue";
import SpeciesTraitSection from "@/components/species/SpeciesTraitSection.vue";
import SpeciesSpellGrants from "@/components/species/SpeciesSpellGrants.vue";
import SpeciesSubraceFields, { type SubraceStatsForm } from "@/components/species/SpeciesSubraceFields.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { Species, SpeciesSize, SpeciesTraitDraft } from "@/types/species.types";
import { useSpeciesTraits } from "@/composables/features/useSpeciesGrants";
import { speciesTraitIds } from "@/rules/speciesTraits";
import { useRuleset } from "@/composables/rules/useRuleset";
import { checkMechanics } from "@/components/features/featureDraft";
import type { ClassFeature } from "@/types/feature.types";
import { markEdited } from "@/ai/provenance";
import { deepEqual } from "@/lib/utils";
import { parseMechanics } from "@/rules/features/mechanics";
import { asiToString, DEFAULT_WALK_SPEED, setSpeedMode, speciesHasWalkSpeed, walkSpeedFromSubrace } from "@/rules/speciesStats";

const props = defineProps<{ species?: Species | null }>();

const router = useRouter();
const { confirm } = useConfirm();
const campaignStore = useCampaignStore();
const { activeCampaignId } = storeToRefs(campaignStore);
const { mutateAsync: createSpecies } = useCreateSpecies();
const { mutateAsync: updateSpecies } = useUpdateSpecies();
const { mutate: deleteSpecies } = useDeleteSpecies();

const SIZES: SpeciesSize[] = ["tiny", "small", "medium", "large"];
const SPEED_TYPES = ["walk", "fly", "swim", "climb", "burrow"] as const;

const saving = ref(false);
const saveError = ref("");

// Maps 3-letter codes and full names → canonical 3-letter key
const ASI_ABILITY_MAP: Record<string, string> = {
  str: "str", strength: "str",
  dex: "dex", dexterity: "dex",
  con: "con", constitution: "con",
  int: "int", intelligence: "int",
  wis: "wis", wisdom: "wis",
  cha: "cha", charisma: "cha",
};

/**
 * Try to parse a simple "+2 DEX, +1 WIS" style string back to a structured map.
 * Supports "+N STAT" and "STAT +N" in any order, 3-letter codes or full names.
 * Returns null if any token can't be parsed — caller falls back to { description }.
 */
function tryParseAsiText(text: string): Record<string, number> | null {
  const parts = text.split(/,\s*/);
  const result: Record<string, number> = {};
  for (const part of parts) {
    const m = part.trim().match(/^\+?(\d+)\s+([A-Za-z]+)$/) ??
              part.trim().match(/^([A-Za-z]+)\s+\+?(\d+)$/);
    if (!m) return null;
    const [val, abilityRaw] = m[1].match(/^\d+$/)
      ? [parseInt(m[1]), m[2].toLowerCase()]
      : [parseInt(m[2]), m[1].toLowerCase()];
    const key = ASI_ABILITY_MAP[abilityRaw];
    if (!key || isNaN(val)) return null;
    result[key] = val;
  }
  return Object.keys(result).length ? result : null;
}

function makeForm(s?: Species | null) {
  return {
    name: s?.name ?? "",
    description: s?.description ?? "",
    size: (s?.size ?? "") as SpeciesSize | "",
    // A new custom species starts at the 5e baseline walk; an existing one keeps what it has.
    speed: (s ? { ...s.speed } : { walk: DEFAULT_WALK_SPEED }) as Partial<Record<typeof SPEED_TYPES[number], number>>,
    asiDescription: asiToString(s?.ability_score_increases ?? null),
    // The trait rows load by id (`loadTraitDrafts`); a new species starts with none.
    traits: [] as SpeciesTraitDraft[],
    languages: [...(s?.languages ?? [])],
    tags: [...(s?.tags ?? [])],
    source: s?.source ?? "",
    subraces: (s?.subraces ?? []).map((sr) => ({
      name: sr.name,
      description: sr.description,
      traits: [] as SpeciesTraitDraft[],
      ability_score_increases: sr.ability_score_increases ?? null,
      asiText: asiToString(sr.ability_score_increases ?? null),
      size: (sr.size ?? "") as SpeciesSize | "",
      speed: { ...sr.speed } as SubraceStatsForm["speed"],
      languages: [...(sr.languages ?? [])],
    })),
    image_url: s?.image_url ?? "",
    focal_point: s?.focal_point ?? null,
    is_shapeshifter: s?.is_shapeshifter ?? false,
    avg_height: s?.avg_height ?? "",
    avg_weight: s?.avg_weight ?? "",
    grantedSpells: (s?.granted_spells ?? []).map((g) => ({ ...g })),
    // Editing an existing species keeps whatever scope it already has —
    // including a stored `null` (global), which `s ? s.campaign_id : …`
    // preserves. `s?.campaign_id ?? activeCampaignId.value` would be wrong
    // here: for an *existing* global species `s.campaign_id` is legitimately
    // null, and `??` can't tell "no species yet" apart from "species has no
    // campaign", so it would silently re-scope the species into whichever
    // campaign happens to be active the next time someone saves it. A new
    // species (no `s`) defaults to the active campaign (#596) rather than
    // "every campaign" — global stays available via CampaignScopeField, it
    // just has to be chosen. No active campaign is a genuine "nothing to
    // scope to yet" case.
    campaign_id: (s ? s.campaign_id : activeCampaignId.value ?? null) as string | null,
  };
}

const form = reactive(makeForm(props.species));

const aiContext = computed(() =>
  buildEntityContext([form.name, toPlainText(form.description)]),
);

/** The trait rows as the editor holds them: a draft per row, each keeping its id so a save updates it in place. */
function draftOf(row: ClassFeature): SpeciesTraitDraft {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? "",
    mechanics: JSON.parse(JSON.stringify(parseMechanics(row.mechanics).mechanics)),
  };
}

// The species lists its traits by id, so the drafts wait for the rows. `loaded` holds what they were when they arrived,
// which a save compares against to see whether the content changed (#606).
const traitRows = useSpeciesTraits(() => (props.species ? [props.species] : []));
const loadedFor = ref<string | null>(null);
const loaded = ref<{ traits: SpeciesTraitDraft[]; subraces: SpeciesTraitDraft[][] } | null>(null);
const traitsPending = computed(() => !!props.species && loadedFor.value !== props.species.id);
function loadTraitDrafts() {
  const s = props.species;
  if (!s || loadedFor.value === s.id || traitRows.isPending.value) return;
  // A save deletes every trait row the drafts do not keep, so drafts built from a failed or short read must never count as
  // loaded: Save stays off until every row the species lists has arrived.
  if (traitRows.isError.value || speciesTraitIds(s).some((id) => !traitRows.rowsById.value.has(id))) {
    if (traitRows.isError.value) saveError.value = "This species' traits could not be loaded, so it cannot be saved. Reload and try again.";
    return;
  }
  form.traits = traitRows.rowsOf(s.features).map(draftOf);
  (s.subraces ?? []).forEach((sr, i) => {
    if (form.subraces[i]) form.subraces[i].traits = traitRows.rowsOf(sr.features).map(draftOf);
  });
  loaded.value = JSON.parse(JSON.stringify({ traits: form.traits, subraces: form.subraces.map((sr) => sr.traits) }));
  loadedFor.value = s.id;
}
watch([() => props.species, traitRows.rowsById, traitRows.isPending], loadTraitDrafts, { immediate: true });

watch(() => props.species, (s) => {
  loadedFor.value = null;
  loaded.value = null;
  Object.assign(form, makeForm(s));
  loadTraitDrafts();
});

const { ruleset: tableRuleset } = useRuleset();
const traitRuleset = computed(() => props.species?.ruleset ?? tableRuleset.value);

function setSpeed(type: typeof SPEED_TYPES[number], raw: string) {
  form.speed = setSpeedMode(form.speed, type, raw);
}

// AppInput requires a v-model, but an empty speed means "delete the key" rather
// than "set it to null" (an explicit null would survive into the payload — see
// the save() guard below). `reactive()` unwraps the computed refs on property
// access, so `speedFields[type]` reads and writes through to setSpeed() exactly
// as the old :value/@input pair did.
const speedFields = reactive(
  Object.fromEntries(
    SPEED_TYPES.map((type) => [
      type,
      computed<number | null>({
        get: () => form.speed[type] ?? null,
        set: (v) => setSpeed(type, v === null ? "" : String(v)),
      }),
    ]),
  ),
) as unknown as Record<typeof SPEED_TYPES[number], number | null>;

const WALK_SPEED_MESSAGE = "Give the species a walking speed, or one on every subrace.";
const walkSpeedSource = computed(() => ({
  speed: form.speed,
  subraces: form.subraces.map((sr) => ({ name: sr.name, description: "", features: {}, speed: sr.speed })),
}));
const hasWalkSpeed = computed(() => speciesHasWalkSpeed(walkSpeedSource.value));
const walkFromSubrace = computed(() => walkSpeedFromSubrace(walkSpeedSource.value));

function addSubrace() {
  form.subraces.push({
    name: "",
    description: "",
    traits: [],
    ability_score_increases: null,
    asiText: "",
    size: "",
    speed: {},
    languages: [],
  });
}

function removeSubrace(i: number) {
  form.subraces.splice(i, 1);
}

async function save() {
  if (!hasWalkSpeed.value) {
    saveError.value = WALK_SPEED_MESSAGE;
    return;
  }
  if (traitsPending.value) return;
  // A trait with a half-filled effect would be stored as the parser could read it; the editor shows what is wrong instead.
  const mechanicsErrors = [...form.traits, ...form.subraces.flatMap((sr) => sr.traits)].flatMap((t) => checkMechanics(t.mechanics).errors);
  if (mechanicsErrors.length > 0) {
    saveError.value = mechanicsErrors[0]!;
    return;
  }
  saving.value = true;
  saveError.value = "";
  try {
    const traitDrafts = (drafts: SpeciesTraitDraft[]) =>
      drafts.filter((t) => t.name.trim()).map((t) => ({ ...t, name: t.name.trim(), mechanics: checkMechanics(t.mechanics).mechanics }));
    const payload = {
      name: form.name.trim(),
      description: form.description || null,
      size: (form.size as SpeciesSize) || null,
      speed: Object.keys(form.speed).length ? form.speed : null,
      ability_score_increases: (() => {
        const t = form.asiDescription.trim();
        if (!t) return null;
        return tryParseAsiText(t) ?? { description: t };
      })(),
      traits: traitDrafts(form.traits),
      languages: form.languages,
      tags: form.tags,
      source: form.source.trim() || null,
      subraces: form.subraces.length
        ? form.subraces.map((sr) => ({
            name: sr.name,
            description: sr.description,
            traits: traitDrafts(sr.traits),
            ability_score_increases: (() => {
              const t = sr.asiText?.trim();
              if (!t) return null;
              return tryParseAsiText(t) ?? { description: t };
            })(),
            // Only what the subrace changes is written; absent means "as the species".
            ...(sr.size ? { size: sr.size } : {}),
            ...(Object.keys(sr.speed).length ? { speed: sr.speed } : {}),
            ...(sr.languages.length ? { languages: sr.languages } : {}),
          }))
        : null,
      image_url: form.image_url || null,
      focal_point: form.focal_point,
      is_shapeshifter: form.is_shapeshifter,
      avg_height: form.avg_height.trim() || null,
      avg_weight: form.avg_weight.trim() || null,
      granted_spells: form.grantedSpells,
      campaign_id: form.campaign_id,
      ai_provenance: props.species?.ai_provenance ?? null,
    };

    // Material edit detection (#606): tags, art, scope and source are
    // carve-outs; any change to the entry's actual content flips `edited`.
    const prior = props.species;
    if (prior?.ai_provenance) {
      const contentChanged =
        payload.name !== prior.name ||
        !deepEqual(payload.description, prior.description) ||
        payload.size !== prior.size ||
        !deepEqual(payload.speed, prior.speed) ||
        !deepEqual(payload.ability_score_increases, prior.ability_score_increases) ||
        !deepEqual(payload.traits, loaded.value?.traits ?? []) ||
        !deepEqual(payload.languages, prior.languages) ||
        !deepEqual(
          payload.subraces,
          prior.subraces
            ? prior.subraces.map(({ features: _features, ...sr }, i) => ({ ...sr, traits: loaded.value?.subraces[i] ?? [] }))
            : null,
        ) ||
        !deepEqual(payload.granted_spells, prior.granted_spells);
      if (contentChanged) payload.ai_provenance = markEdited(prior.ai_provenance);
    }

    if (props.species) {
      await updateSpecies({ id: props.species.id, update: payload });
    } else {
      await createSpecies(payload);
    }
    router.push("/species");
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : "Failed to save.";
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!props.species) return;
  const ok = await confirm(`Delete "${props.species.name}"? This cannot be undone.`, { confirmLabel: "Delete" });
  if (!ok) return;
  router.push("/species");
  deleteSpecies(props.species);
}

defineExpose({
  saving,
  canSave: computed(() => !saving.value && !traitsPending.value && !!form.name.trim() && hasWalkSpeed.value),
  save,
  remove,
})
</script>
