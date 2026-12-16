<template>
  <div class="space-y-4">

    <!-- Background picker -->
    <div class="space-y-3">
      <p class="text-label-lg font-semibold text-muted-foreground">BACKGROUND</p>
      <div v-if="!allBackgrounds?.length" class="rounded-lg border border-border bg-card p-6 text-center">
        <p class="text-body text-muted-foreground italic">No backgrounds in the campaign yet. Skip for now.</p>
      </div>
      <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button v-for="bg in allBackgrounds" :key="bg.id" type="button"
          class="group rounded-lg border bg-card overflow-hidden text-left transition-all"
          :class="f.background_id === bg.id
            ? 'border-primary ring-1 ring-primary'
            : 'border-border hover:border-primary/40'"
          @click="onBackgroundSelect(bg.id)">

          <!-- Portrait thumbnail -->
          <div v-if="!lowArt" class="relative h-24 bg-muted overflow-hidden shrink-0">
            <FocalImage
              :src="bg.image_url"
              :alt="bg.name"
              format="landscape"
              :focal-point="bg.focal_point ?? null"
              :placeholder="placeholderUrl('background')"
              class="group-hover:scale-105 transition-transform duration-300"
              record
            />
            <!-- Selected badge -->
            <div v-if="f.background_id === bg.id"
              class="absolute top-1.5 right-1.5 size-5 rounded-full bg-primary flex items-center justify-center">
              <IconCheck class="size-3 text-primary-foreground" />
            </div>
            <!-- Feat badge -->
            <div v-if="originFeatOf(bg)"
              class="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-label text-gold-300 leading-none">
              ✦ {{ originFeatOf(bg)!.name }}
            </div>
          </div>

          <div class="p-2.5">
            <div class="flex items-start gap-2">
              <p class="min-w-0 flex-1 text-heading-sm font-bold text-foreground leading-tight">{{ bg.name }}</p>
              <!-- Low art: the picture block that carried the selected mark is gone (#1179). -->
              <IconCheck v-if="lowArt && f.background_id === bg.id" class="size-4 shrink-0 text-primary" aria-label="Selected" />
            </div>
            <p v-if="lowArt && originFeatOf(bg)" class="mt-0.5 text-label text-primary">✦ {{ originFeatOf(bg)!.name }}</p>
            <!-- Proficiencies summary -->
            <div class="mt-1.5 flex flex-wrap gap-1">
              <span v-for="sk in bg.skill_proficiencies" :key="sk"
                class="px-1.5 py-0.5 rounded bg-primary/10 border border-primary/20 text-label text-primary">
                {{ sk }}
              </span>
              <TagChip v-for="t in bg.tool_proficiencies" :key="t">
                {{ t }}
              </TagChip>
              <TagChip v-if="bg.languages?.length">
                {{ bg.languages.length === 1 ? bg.languages[0] : `${bg.languages.length} languages` }}
              </TagChip>
            </div>
            <p v-if="featureOf(bg)" class="text-caption text-muted-foreground mt-1.5 italic line-clamp-1">
              {{ featureOf(bg)!.name }}
            </p>
            <p v-if="bgSourceLabel(bg)" class="text-caption-sm text-muted-foreground/50 mt-1">
              {{ bgSourceLabel(bg) }}
            </p>
          </div>
        </button>
      </div>

      <!-- Ability score increase (2024 PHB) -->
      <BackgroundAsiPicker
        v-if="is2024 && selectedBg?.asi_ability_trio"
        v-model="backgroundAsiChoice"
        :trio="selectedBg.asi_ability_trio"
      />

      <!-- Origin feat grant (2024 PHB) -->
      <BackgroundOriginFeatBadge
        v-if="is2024 && originFeat"
        :origin-feat="originFeat.originFeat"
      />

      <!-- The origin feat's own choices (Skilled's skills, Magic Initiate's spells), asked as a level-up asks a feat's -->
      <template v-if="is2024 && originFeat">
        <p v-if="originFeatChoices.isLoading.value" class="text-body text-muted-foreground italic">
          Reading your origin feat…
        </p>
        <LevelUpChoices
          v-model:values="originFeatChoices.values.value"
          v-model:swaps="originFeatChoices.swapPicks.value"
          v-model:complete="originFeatChoices.complete.value"
          :due="originFeatChoices.due.value"
          :swap-offers="[]"
          :context="originFeatChoices.optionContext.value"
          :feats-by-id="originFeatChoices.featuresById.value"
          :feats-allowed="originFeatChoices.featsAllowed.value"
          :spell-variant-for="originFeatChoices.spellVariantFor"
        />
      </template>

      <!-- Starting equipment: granted when this step saves the character, so it is chosen here -->
      <div v-if="selectedBg?.equipment || selectedBg?.equipment_grants" class="rounded-lg border border-primary/20 bg-primary/3 p-3 space-y-2">
        <p class="text-label-lg font-semibold text-primary/80">STARTING EQUIPMENT</p>
        <RichTextViewer v-if="selectedBg.equipment" :content="selectedBg.equipment" class="text-body text-foreground/80" />
        <SegmentedControl
          v-if="backgroundEquipmentOptions.b"
          v-model="backgroundEquipmentChoice"
          :options="LOADOUT_OPTIONS"
          aria-label="Background loadout"
        />
        <p v-if="backgroundLoadoutText" class="text-caption text-muted-foreground">Adds {{ backgroundLoadoutText }}.</p>
        <AppCheckbox
          v-if="backgroundLoadoutText"
          v-model="importBackgroundEquipment"
          align="start"
          label-role="caption"
          label="Add this equipment to my inventory automatically."
        />
      </div>
    </div>

    <!-- Identity (collapsible) -->
    <div class="rounded-lg border border-border bg-card">
      <AppButton
        variant="ghost"
        size="md"
        block
        class="justify-between"
        @click="showIdentity = !showIdentity"
      >
        <span>IDENTITY · ALIGNMENT · AGE · APPEARANCE</span>
        <span class="text-base transition-transform" :class="showIdentity ? '' : '-rotate-90'">▾</span>
      </AppButton>
      <div v-if="showIdentity" class="px-3 pb-3 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span class="field-label">Alignment</span>
            <AppSelect v-model="f.alignment" tone="filled" size="body" weight="normal" block>
              <option value="">—</option>
              <option v-for="a in ALIGNMENT_OPTIONS" :key="a" :value="a">{{ a }}</option>
            </AppSelect>
          </label>
          <!-- Deity: free-text + optional campaign deity suggestions -->
          <div class="block relative">
            <span class="field-label">Deity</span>
            <AppInput
              v-model="f.deity"
              tone="filled"
              size="body"
              placeholder="Tyr, Mielikki, none…"
              autocomplete="off"
              @input="f.deity_id = null"
              @focus="showDeityDropdown = true"
              @blur="hideDeityDropdown"
            />
            <ul
              v-if="showDeityDropdown && deityHints.length"
              data-slip class="absolute z-50 top-full left-0 right-0 mt-1 bg-card border border-border rounded-md shadow-lg max-h-48 overflow-y-auto"
            >
              <li v-for="d in deityHints" :key="d.id">
                <AppButton
                  variant="menu"
                  size="body"
                  block
                  class="items-baseline"
                  @mousedown.prevent="selectDeity(d.id, d.name)"
                >
                  <span>{{ d.name }}</span>
                  <span v-if="d.titles" class="text-muted-foreground text-xs truncate">· {{ d.titles }}</span>
                </AppButton>
              </li>
            </ul>
          </div>
        </div>
        <div class="block">
          <span class="field-label">Born</span>
          <CalendarDateInput
            label="Birth"
            :model-value="{ year: f.born_year ?? null, month: f.born_month ?? null, day: f.born_day ?? null }"
            tone="filled"
            @update:model-value="Object.assign(f, { born_year: $event.year, born_month: $event.month, born_day: $event.day })"
          />
          <p class="mt-1 text-label text-muted-foreground">A birth date replaces the age description on the sheet.</p>
        </div>
        <div class="grid grid-cols-3 gap-2">
          <label class="block">
            <span class="field-label">Age (description)</span>
            <AppInput v-model="f.age" tone="filled" size="body" placeholder="ancient, young…" />
          </label>
          <label class="block">
            <span class="field-label">Gender</span>
            <AppInput v-model="f.gender" tone="filled" size="body" />
          </label>
          <label class="block">
            <span class="field-label">Pronouns</span>
            <AppInput v-model="f.pronouns" tone="filled" size="body" placeholder="she/her" />
          </label>
        </div>
        <label class="block">
          <span class="field-label">Physical Description</span>
          <RichTextEditor v-model="f.physical_description" size="sm"
            placeholder="Hair, build, scars, anything that helps the table picture them." />
        </label>
      </div>
    </div>

    <!-- Personality (collapsible) -->
    <div class="rounded-lg border border-border bg-card">
      <AppButton
        variant="ghost"
        size="md"
        block
        class="justify-between"
        @click="showPersonality = !showPersonality"
      >
        <span>PERSONALITY · IDEALS · BONDS · FLAWS</span>
        <span class="text-base transition-transform" :class="showPersonality ? '' : '-rotate-90'">▾</span>
      </AppButton>
      <div v-if="showPersonality" class="px-3 pb-3 space-y-2">
        <label class="block">
          <span class="field-label">Personality Traits</span>
          <RichTextEditor v-model="f.personality_traits" size="sm"
            placeholder="Two short traits that shape their behaviour." />
        </label>
        <label class="block">
          <span class="field-label">Ideals</span>
          <RichTextEditor v-model="f.ideals" size="sm"
            placeholder="What drives them: justice, freedom, knowledge…" />
        </label>
        <label class="block">
          <span class="field-label">Bonds</span>
          <RichTextEditor v-model="f.bonds" size="sm"
            placeholder="People, places, or artifacts they'd die for." />
        </label>
        <label class="block">
          <span class="field-label">Flaws</span>
          <RichTextEditor v-model="f.flaws" size="sm"
            placeholder="One clear weakness that gets them in trouble." />
        </label>
      </div>
    </div>

    <!-- Notes -->
    <div>
      <p class="text-label-lg font-semibold text-muted-foreground mb-2">BACKSTORY &amp; NOTES</p>
      <RichTextEditor :key="notesRevision" v-model="f.notes" placeholder="Background, goals, secrets…" size="sm" />
    </div>
  </div>
</template>

<script setup lang="ts">
import TagChip from "@/components/common/TagChip.vue";
import { ref, computed } from "vue";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { backgroundSourceKey, useBackgroundFeatures } from "@/composables/rules/useBackgrounds";
import type { Background } from "@/types/background.types";
import CalendarDateInput from "@/components/common/controls/CalendarDateInput.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import { useCharacterBackstoryField } from "@/composables/party/useCharacterFamiliarFields";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import BackgroundAsiPicker from "@/components/backgrounds/BackgroundAsiPicker.vue";
import LevelUpChoices from "@/components/features/LevelUpChoices.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import BackgroundOriginFeatBadge from "@/components/backgrounds/BackgroundOriginFeatBadge.vue";
import { IconCheck } from "@/lib/icons";
import { usePlayerDeities } from "@/composables/deities/useDeities";
import { useRuleset } from "@/composables/rules/useRuleset";
import type { CharacterCreationForm } from "@/composables/party/useCharacterCreationForm";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const { form } = defineProps<{ form: CharacterCreationForm }>();
const { lowArt } = useLowArt();

const {
  f, allBackgrounds, selectedBg, onBackgroundSelect, backgroundAsiChoice, originFeat, originFeatChoices,
  backgroundEquipmentOptions, backgroundEquipmentChoice, backgroundLoadoutText, importBackgroundEquipment,
} = form;
const LOADOUT_OPTIONS: SegmentedOption<"a" | "b">[] = [
  { value: "a", label: "Choice A" },
  { value: "b", label: "Choice B" },
];
const { is2024 } = useRuleset();
const { notesRevision } = useCharacterBackstoryField(f);
// A background's feature and its origin feat are rows it points at: one read for the whole list.
const { featureOf, originFeatOf } = useBackgroundFeatures(() => allBackgrounds.value ?? []);
const { labelFor } = useSourceTitles();
function bgSourceLabel(bg: Background): string | null {
  return labelFor(backgroundSourceKey(bg), bg.source_title);
}

const showIdentity    = ref(false);
const showPersonality = ref(false);

// ── Deity suggestions ────────────────────────────────────────────────────────
// A player never selects `deities` (its policy is the DM's): the server answers which ones the party knows.
const { data: allDeities } = usePlayerDeities();
const showDeityDropdown = ref(false);

const deityHints = computed(() => {
  const list = allDeities.value ?? [];
  if (!list.length) return [];
  const q = (f.deity ?? "").toLowerCase().trim();
  const filtered = q
    ? list.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.alternate_names?.some((n) => n.toLowerCase().includes(q)),
      )
    : list;
  return filtered.slice(0, 8);
});

function selectDeity(id: string, name: string) {
  f.deity    = name;
  f.deity_id = id;
  showDeityDropdown.value = false;
}

function hideDeityDropdown() {
  // Small delay so mousedown on a list item fires before blur hides the list
  setTimeout(() => { showDeityDropdown.value = false; }, 150);
}

const ALIGNMENT_OPTIONS = [
  "Lawful Good",    "Neutral Good",    "Chaotic Good",
  "Lawful Neutral", "True Neutral",    "Chaotic Neutral",
  "Lawful Evil",    "Neutral Evil",    "Chaotic Evil",
  "Unaligned",
] as const;
</script>

<style scoped>
@reference "@/assets/main.css";
.field-label {
  @apply block text-label-lg font-semibold text-muted-foreground mb-1;
}
</style>
