<template>
  <PageHeader
    :title="isNew ? 'New Class' : (record?.cls.class_name || form.class_name || 'Custom Class')"
    :description="isLibrary ? 'Read only. Duplicate it to customise.' : 'Design your custom class: features, proficiencies, and level progression'"
  >
    <template v-if="isNew || (isEditing && existing)" #actions>
      <AppButton
        v-if="!isNew"
        variant="subtle"
        size="md"
        label="Cancel"
        @click="onCancel"
      />
      <AppButton
        v-if="!isNew"
        variant="destructive"
        size="md"
        label="Delete"
        :icon="IconDelete"
        @click="remove"
      />
      <AppButton
        variant="primary"
        size="md"
        :icon="IconSave"
        :label="saving ? 'Saving…' : isNew ? 'Create' : 'Save'"
        :disabled="saving || !canSave"
        @click="save"
      />
    </template>

    <CustomClassSheet v-if="!isNew && (!isEditing || isLibrary) && record" :cls="record.cls" />

    <div v-else class="max-w-2xl mx-auto space-y-6">
      <p v-if="saveError" class="text-body text-destructive">{{ saveError }}</p>

      <!-- ── Section 1: Identity ────────────────────────────────────────────── -->
      <section class="rounded-lg border border-border bg-card p-4 space-y-4">
        <h2 class="text-label-lg uppercase text-muted-foreground">Identity</h2>

        <!-- Portrait in a narrow column, as the species editor does: at full card
             width a 2:3 drop zone pushes every field a screen down. -->
        <div class="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-4 items-start">
          <EntityImageBlock
            :model-value="form.image_url"
            :focal-point="form.focal_point"
            show-focal-point
            bucket="class-images"
            @update:model-value="form.image_url = $event || null"
            @update:focal-point="form.focal_point = $event"
          />
          <div class="space-y-4">
            <div>
              <label class="block text-eyebrow text-muted-foreground mb-1.5">CLASS NAME</label>
              <AppInput
                v-model="form.class_name"
                tone="card"
                size="body"
                placeholder="e.g. Witch Hunter"
              />
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-eyebrow text-muted-foreground mb-1.5">HIT DIE</label>
                <AppSelect v-model.number="form.hit_die" size="body" weight="normal" block>
                  <option :value="6">d6</option>
                  <option :value="8">d8</option>
                  <option :value="10">d10</option>
                  <option :value="12">d12</option>
                </AppSelect>
              </div>

              <div>
                <label class="block text-eyebrow text-muted-foreground mb-1.5">PRIMARY ABILITY</label>
                <AppInput
                  v-model="form.primary_ability"
                  tone="card"
                  size="body"
                  placeholder="e.g. Strength or Dexterity"
                />
              </div>

              <div>
                <label class="block text-eyebrow text-muted-foreground mb-1.5">SUBCLASS-GRANTING LEVEL</label>
                <AppInput
                  v-model.number="form.subclass_level"
                  type="number"
                  tone="card"
                  size="body"
                  min="1"
                  max="20"
                />
              </div>

              <div>
                <label class="block text-eyebrow text-muted-foreground mb-1.5">CAMPAIGN SCOPE</label>
                <AppSelect v-model="campaignScope" size="body" weight="normal" block>
                  <option value="all">All my campaigns</option>
                  <option v-for="c in campaigns" :key="c.id" :value="c.id">{{ c.name }}</option>
                </AppSelect>
              </div>
            </div>

            <AppCheckbox
              v-model="form.capabilities"
              value="wild_shape"
              label="This class can Wild Shape"
              hint="Gives the class the druid's Wild Shape: forms, uses and the sheet's Wild Shape tab."
            />
            <AppCheckbox
              v-model="form.capabilities"
              :value="JACK_OF_ALL_TRADES"
              label="This class has Jack of All Trades"
              hint="From 2nd level in the class, half the proficiency bonus on a check made without proficiency: any ability check under the 2014 rules, initiative too; only a skill check under 2024."
            />
          </div>
        </div>
      </section>

      <!-- ── Section 2: Proficiencies ───────────────────────────────────────── -->
      <CustomClassProficienciesPanel
        :saving-throws="form.saving_throws"
        :armor-proficiencies="form.armor_proficiencies"
        :weapon-proficiencies="form.weapon_proficiencies"
        :skill-choice-count="form.skill_choice_count"
        :skill-choices="form.skill_choices"
        @update:skill-choice-count="form.skill_choice_count = $event"
        @update:skill-choices="form.skill_choices = $event"
        @update:saving-throws="form.saving_throws = $event"
        @update:armor-proficiencies="form.armor_proficiencies = $event"
        @update:weapon-proficiencies="form.weapon_proficiencies = $event"
      />

      <!-- ── Section 3: Features per level ─────────────────────────────────── -->
      <CustomClassFeaturesPerLevel
        :features="form.features"
        :all-feature-options="allFeatureOptions"
        :ruleset="existing?.ruleset ?? null"
        asi-helper
        @update:features="form.features = $event"
      />

      <!-- ── Section 4: Spellcasting ─────────────────────────────────────────── -->
      <CustomClassSpellSlots
        :is-spellcaster="form.isSpellcaster"
        :spell-slots="form.spell_slots"
        :spells-known="form.spells_known"
        :cantrips-known="form.cantrips_known"
        :slot-recovery="form.slot_recovery"
        :caster-type="form.caster_type"
        :prepared-ability="form.prepared_ability"
        :prepared-divisor="form.prepared_divisor"
        @update:is-spellcaster="form.isSpellcaster = $event"
        @update:spell-slots="form.spell_slots = $event"
        @update:spells-known="form.spells_known = $event"
        @update:cantrips-known="form.cantrips_known = $event"
        @update:slot-recovery="form.slot_recovery = $event"
        @update:caster-type="form.caster_type = $event"
        @update:prepared-ability="form.prepared_ability = $event"
        @update:prepared-divisor="form.prepared_divisor = $event"
      />
    </div>
  </PageHeader>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useCampaignStore } from "@/stores/campaign";
import PageHeader from "@/components/common/list/PageHeader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityImageBlock from "@/components/common/entity/EntityImageBlock.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { IconDelete, IconSave } from '@/lib/icons';
import { canEditClass, useClass, useCreateCustomClass, useUpdateCustomClass, useDeleteCustomClass } from "@/composables/rules/useCustomClasses";
import { useAuthStore } from "@/stores/auth";
import CustomClassSheet from "@/components/levelup/CustomClassSheet.vue";
import CustomClassProficienciesPanel from "@/components/levelup/CustomClassProficienciesPanel.vue";
import CustomClassFeaturesPerLevel from "@/components/levelup/CustomClassFeaturesPerLevel.vue";
import CustomClassSpellSlots from "@/components/levelup/CustomClassSpellSlots.vue";
import { useAllFeatures } from "@/composables/rules/useFeatures";
import { useDmCampaigns } from "@/composables/campaign/useCampaigns";
import type { HitDie, PreparedAbility } from "@/levelup/customTypes";
import type { CasterType } from "@/types/spell.types";
import { markEdited } from "@/ai/provenance";
import { deepEqual } from "@/lib/utils";
import { JACK_OF_ALL_TRADES } from "@/rules/skillCheck";

const route = useRoute();
const router = useRouter();

const isNew = computed(() => route.name === "custom-class-new");
const isEditing = computed(() => route.query.edit === "true");
const id = computed(() => (isNew.value ? "" : (route.params.id as string)));

function onCancel() {
  const q = { ...route.query };
  delete q.edit;
  router.push({ query: q });
}

const { data: record } = useClass(id);
const auth = useAuthStore();
// A class the viewer cannot edit (a library class, a shared book class, a DM's class read by a player) is read-only:
// `?edit=true` on one just opens its sheet.
const editable = computed(() =>
  record.value !== undefined && canEditClass(record.value.cls, { userId: auth.user?.id ?? null, isAdmin: auth.isAppAdmin }),
);
const isLibrary = computed(() => record.value !== undefined && !editable.value);
const existing = computed(() => (editable.value && record.value?.kind === "custom" ? record.value.cls : undefined));
const { data: campaignList } = useDmCampaigns();
const campaigns = computed(() => campaignList.value ?? []);
const { data: allFeatures } = useAllFeatures();

const { mutateAsync: create } = useCreateCustomClass();
const { mutateAsync: update } = useUpdateCustomClass();
const { mutateAsync: del } = useDeleteCustomClass();

// ── Feature lookup helpers ────────────────────────────────────────────────────

const allFeatureOptions = computed(() =>
  (allFeatures.value ?? []).map(f => ({ id: f.id, name: f.name })),
);

// ── Form state ────────────────────────────────────────────────────────────────

function emptySlotGrid(): number[][] {
  return Array.from({ length: 20 }, () => Array(9).fill(0));
}

interface FormState {
  class_name: string;
  hit_die: HitDie;
  primary_ability: string;
  saving_throws: string[];
  armor_proficiencies: string[];
  weapon_proficiencies: string[];
  skill_choice_count: number;
  skill_choices: string[];
  subclass_level: number;
  features: Record<string, string[]>;
  isSpellcaster: boolean;
  spell_slots: number[][];
  spells_known: number[] | null;
  cantrips_known: number[] | null;
  slot_recovery: "short" | "long";
  caster_type: CasterType;
  prepared_ability: PreparedAbility | null;
  prepared_divisor: number | null;
  image_url: string | null;
  focal_point: { x: number; y: number } | null;
  capabilities: string[];
}

const form = ref<FormState>({
  class_name: "",
  hit_die: 8,
  primary_ability: "",
  saving_throws: [],
  armor_proficiencies: [],
  weapon_proficiencies: [],
  // What the column defaults to: 2, from any skill.
  skill_choice_count: 2,
  skill_choices: [],
  subclass_level: 3,
  features: {},
  isSpellcaster: false,
  spell_slots: emptySlotGrid(),
  spells_known: null,
  cantrips_known: null,
  slot_recovery: "long",
  caster_type: "none",
  prepared_ability: "wis",
  prepared_divisor: 1,
  image_url: null,
  focal_point: null,
  capabilities: [],
});

// Same default flip as items/spells/species/locations (#596): a new custom
// class defaults to the DM's active campaign rather than "all my campaigns",
// so a homebrew class written for one grimdark campaign doesn't quietly show
// up in a lighthearted one. "All my campaigns" stays one dropdown choice away
// for the homebrew that genuinely belongs everywhere. No active campaign is a
// genuine "nothing to scope to yet" case, so it falls back to "all".
const { activeCampaignId } = storeToRefs(useCampaignStore());
const campaignScope = ref<string>(activeCampaignId.value ?? "all");

watch(existing, (val) => {
  if (!val) return;
  const raw = JSON.parse(JSON.stringify(val)) as typeof val;
  // Normalise slot grid: ensure 20 rows × 9 columns even if DB had partial data
  const rawSlots = (raw.spell_slots ?? null) as number[][] | null;
  const slotGrid = rawSlots
    ? Array.from({ length: 20 }, (_, i) => {
        const row = rawSlots[i] ?? [];
        return Array.from({ length: 9 }, (_, j) => row[j] ?? 0);
      })
    : emptySlotGrid();
  form.value = {
    class_name: raw.class_name,
    hit_die: raw.hit_die as HitDie,
    primary_ability: raw.primary_ability ?? "",
    saving_throws: raw.saving_throws,
    armor_proficiencies: raw.armor_proficiencies,
    weapon_proficiencies: raw.weapon_proficiencies,
    skill_choice_count: raw.skill_choice_count,
    skill_choices: raw.skill_choices,
    subclass_level: raw.subclass_level,
    features: raw.features,
    isSpellcaster: rawSlots !== null,
    spell_slots: slotGrid,
    spells_known: (raw.spells_known as number[] | null) ?? null,
    cantrips_known: (raw.cantrips_known as number[] | null) ?? null,
    slot_recovery: (raw.slot_recovery as "short" | "long") ?? "long",
    caster_type: (raw.caster_type as CasterType) !== "none" ? (raw.caster_type as CasterType) : rawSlots !== null ? "prepared" : "none",
    prepared_ability: raw.prepared_ability ?? "wis",
    prepared_divisor: raw.prepared_divisor ?? 1,
    image_url: raw.image_url,
    focal_point: raw.focal_point,
    // A class row cached by an older build has no capabilities yet (#934).
    capabilities: raw.capabilities ?? [],
  };
  campaignScope.value = raw.campaign_id ?? "all";
}, { immediate: true });

// ── Save / Delete ─────────────────────────────────────────────────────────────

const saving = ref(false);
const saveError = ref("");
const canSave = computed(() => form.value.class_name.trim() !== "");

function capabilitiesUnknown(): boolean {
  const row = existing.value;
  return !!row && !Array.isArray(row.capabilities) && form.value.capabilities.length === 0;
}

async function save() {
  if (!canSave.value) return;
  saving.value = true;
  saveError.value = "";
  const content = {
    class_name: form.value.class_name.trim(),
    hit_die: form.value.hit_die,
    primary_ability: form.value.primary_ability.trim() || null,
    saving_throws: form.value.saving_throws,
    armor_proficiencies: form.value.armor_proficiencies,
    weapon_proficiencies: form.value.weapon_proficiencies,
    skill_choice_count: form.value.skill_choice_count,
    skill_choices: form.value.skill_choices,
    subclass_level: form.value.subclass_level,
    features: form.value.features,
    spell_slots: form.value.isSpellcaster ? form.value.spell_slots : null,
    spells_known: form.value.isSpellcaster ? (form.value.spells_known ?? null) : null,
    cantrips_known: form.value.isSpellcaster ? (form.value.cantrips_known ?? null) : null,
    slot_recovery: form.value.isSpellcaster ? form.value.slot_recovery : "long",
    caster_type: form.value.isSpellcaster ? form.value.caster_type : "none",
    prepared_ability: form.value.isSpellcaster && form.value.caster_type !== "known" ? form.value.prepared_ability : null,
    prepared_divisor: form.value.isSpellcaster && form.value.caster_type !== "known" ? form.value.prepared_divisor : null,
    // A row cached by a build before #934 has no `capabilities`, and the form
    // shows it as none until the fresh row lands. Saving that would strip Wild
    // Shape from the definition and every character of the class, so an
    // untouched box over such a row leaves the column alone.
    ...(capabilitiesUnknown() ? {} : { capabilities: form.value.capabilities }),
  };
  // Material edit detection: any change to the class's rules content means a
  // human has now authored part of an AI-generated class. Campaign scope is a
  // carve-out. `source` is kept as stored so a generated class stays "Grimoire:AI".
  const row = existing.value;
  const contentChanged = !!row && Object.entries(content).some(
    ([key, value]) => !deepEqual(value, row[key as keyof typeof row]),
  );
  const payload = {
    ...content,
    // The picture is not rules content: swapping it must not mark an AI class as edited.
    image_url: form.value.image_url,
    focal_point: form.value.focal_point,
    source: row?.source ?? null,
    ai_provenance: contentChanged ? markEdited(row?.ai_provenance) : (row?.ai_provenance ?? null),
    campaign_id: campaignScope.value === "all" ? null : campaignScope.value,
  };
  try {
    if (isNew.value) {
      // A new class has no older cached row, so its list is always known.
      await create({ ...payload, capabilities: form.value.capabilities });
    } else {
      await update({ id: id.value, update: payload });
    }
    void router.push("/levelup/classes");
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : "Failed to save.";
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!confirm(`Delete "${form.value.class_name}"? This cannot be undone.`)) return;
  try {
    if (!existing.value) return;
    await del(existing.value);
    void router.push("/levelup/classes");
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : "Failed to delete.";
  }
}
</script>
