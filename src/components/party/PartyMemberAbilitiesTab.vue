<template>
  <!-- Ability scores -->
  <p class="text-label-lg font-semibold text-muted-foreground uppercase">
    Ability Scores
  </p>
  <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
    <label
      v-for="stat in ABILITY_STATS"
      :key="stat.key"
      class="flex flex-col items-center gap-1"
    >
      <span class="text-label font-semibold text-muted-foreground">{{ stat.label }}</span>
      <AppInput
        :model-value="form[stat.key]"
        type="number"
        min="1"
        max="30"
        tone="filled"
        size="body-xs"
        align="center"
        @update:model-value="(v) => patch({ [stat.key]: Number(v) })"
      />
      <span
        class="text-label-lg font-bold"
        :class="mod(form[stat.key]) >= 0 ? 'text-ink-success' : 'text-destructive'"
      >
        {{ mod(form[stat.key]) >= 0 ? "+" : "" }}{{ mod(form[stat.key]) }}
      </span>
    </label>
  </div>

  <!-- Combat stats -->
  <p class="text-label-lg font-semibold text-muted-foreground uppercase mt-2">
    Combat
  </p>
  <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
    <label class="block">
      <span class="field-label">Max HP from hit dice</span>
      <AppInput
        :model-value="form.max_hp"
        title="The hit dice and Constitution part. What its features and gear add (Dwarven Toughness, Tough) is added on top wherever hit points are shown."
        type="number"
        min="1"
        tone="filled"
        size="body"
        @update:model-value="(v) => patch({ max_hp: Number(v) })"
      />
    </label>
    <label class="block">
      <span class="field-label">Current HP</span>
      <AppInput
        :model-value="form.current_hp"
        type="number"
        tone="filled"
        size="body"
        @update:model-value="(v) => patch({ current_hp: Number(v) })"
      />
    </label>
    <label class="block">
      <span class="field-label">Temp HP</span>
      <AppInput
        :model-value="form.temp_hp"
        type="number"
        min="0"
        tone="filled"
        size="body"
        @update:model-value="(v) => patch({ temp_hp: Number(v) })"
      />
    </label>
    <AcBreakdownField class="col-span-2 sm:col-span-3" :breakdown="acBreakdown" />
    <label class="block">
      <span class="field-label">Speed (ft)</span>
      <AppInput
        :model-value="form.speed"
        type="number"
        min="0"
        step="5"
        tone="filled"
        size="body"
        @update:model-value="(v) => patch({ speed: Number(v) })"
      />
    </label>
    <label class="block">
      <span class="field-label">Initiative Bonus</span>
      <AppInput
        :model-value="form.initiative_bonus"
        type="number"
        tone="filled"
        size="body"
        placeholder="extra on top of DEX (e.g. Alert +5)"
        @update:model-value="(v) => patch({ initiative_bonus: Number(v) })"
      />
    </label>
    <label class="block">
      <span class="field-label">Carry Capacity Override</span>
      <AppInput
        :model-value="form.carry_capacity_override"
        type="text"
        tone="filled"
        size="body"
        placeholder="*2, +30, 150 (blank = STR×15)"
        @update:model-value="(v) => patch({ carry_capacity_override: v || null })"
      />
    </label>
    <label class="block col-span-2 sm:col-span-3">
      <span class="field-label">Other senses (class, feats, items, spells)</span>
      <AppInput
        :model-value="form.senses ?? ''"
        type="text"
        tone="filled"
        size="body"
        maxlength="200"
        placeholder="darkvision 60 ft., blindsight 10 ft."
        @update:model-value="(v) => patch({ senses: v || null })"
      />
      <span v-if="speciesDarkvisionFeet > 0" class="text-caption text-muted-foreground">
        From species: darkvision {{ speciesDarkvisionFeet }} ft.
      </span>
    </label>
  </div>

  <!-- Computed passives (read-only) -->
  <div class="rounded-lg bg-muted/30 border border-border p-3 grid grid-cols-3 gap-2 text-center">
    <div>
      <p class="text-eyebrow text-muted-foreground">PASSIVE PERC.</p>
      <p class="text-heading-sm font-bold text-foreground">{{ passivePerception }}</p>
    </div>
    <div>
      <p class="text-eyebrow text-muted-foreground">PASSIVE INS.</p>
      <p class="text-heading-sm font-bold text-foreground">{{ passiveInsight }}</p>
    </div>
    <div>
      <p class="text-eyebrow text-muted-foreground">PASSIVE INV.</p>
      <p class="text-heading-sm font-bold text-foreground">{{ passiveInvestigation }}</p>
    </div>
  </div>

</template>

<script setup lang="ts">
import { computed } from "vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import type { AbilitiesFormSlice } from "./partyMemberForm.types";
import type { SkillProficiencies } from "@/types/party.types";
import type { SkillCheckSource } from "@/rules/skillCheck";
import type { AcBreakdown } from "@/rules/armorClass";
import AcBreakdownField from "./AcBreakdownField.vue";

const ABILITY_STATS = [
  { key: "str" as const, label: "STR" },
  { key: "dex" as const, label: "DEX" },
  { key: "con" as const, label: "CON" },
  { key: "int" as const, label: "INT" },
  { key: "wis" as const, label: "WIS" },
  { key: "cha" as const, label: "CHA" },
];

const { form, skillProficiencies, profBonus, passive, acBreakdown, speciesDarkvisionFeet = 0 } = defineProps<{
  form: AbilitiesFormSlice;
  /** The AC as the character is right now, from `useArmorClass().acBreakdownFor`. */
  acBreakdown: AcBreakdown;
  /** What the species already grants, shown so nobody types it again (0 for none). */
  speciesDarkvisionFeet?: number;
  skillProficiencies: SkillProficiencies;
  profBonus: number;
  /** The saved character's passive derivation (`useMemberPassives`), scoring the scores and proficiencies being edited. */
  passive: (skill: keyof SkillProficiencies, source: SkillCheckSource) => number;
}>();

const emit = defineEmits<{
  "update:form": [patch: Partial<AbilitiesFormSlice>];
}>();

function patch(p: Partial<AbilitiesFormSlice>) {
  emit("update:form", p);
}

function mod(score: number) {
  return Math.floor((score - 10) / 2);
}

const checkSource = computed(() => ({
  str: form.str, dex: form.dex, con: form.con, int: form.int, wis: form.wis, cha: form.cha,
  proficiency_bonus: profBonus,
  skill_proficiencies: skillProficiencies,
}));

const passivePerception = computed(() => passive("perception", checkSource.value));
const passiveInsight = computed(() => passive("insight", checkSource.value));
const passiveInvestigation = computed(() => passive("investigation", checkSource.value));
</script>

<style scoped>
@reference "@/assets/main.css";
.field-label {
  @apply block text-label-lg font-semibold text-muted-foreground mb-1;
}
</style>
