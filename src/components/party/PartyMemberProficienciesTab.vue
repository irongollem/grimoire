<template>
  <!-- Saving throws -->
  <p class="text-label-lg font-semibold text-muted-foreground uppercase">
    Saving Throw Proficiencies
  </p>
  <div class="grid grid-cols-3 gap-2">
    <AppCheckbox
      v-for="save in SAVE_STATS"
      :key="save.key"
      :model-value="form.saving_throw_proficiencies.includes(save.key)"
      label-layout="row"
      @update:model-value="toggleSave(save.key)"
    >
      <span>{{ save.label }}</span>
      <span class="text-label text-muted-foreground">{{ saveBonus(save.key) }}</span>
    </AppCheckbox>
  </div>

  <!-- Skills -->
  <p class="text-label-lg font-semibold text-muted-foreground uppercase mt-2">
    Skills
  </p>
  <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
    <div v-for="skill in SKILLS" :key="skill.key" class="flex items-center gap-2">
      <div class="flex rounded overflow-hidden border border-border text-label font-semibold shrink-0">
        <button
          v-for="level in PROF_LEVELS"
          :key="level.value"
          type="button"
          class="px-1.5 py-0.5 transition-colors"
          :class="
            (form.skill_proficiencies[skill.key] ?? 'none') === level.value
              ? 'bg-primary text-primary-foreground'
              : 'bg-card text-muted-foreground hover:text-foreground'
          "
          @click="setSkillProf(skill.key, level.value)"
        >
          {{ level.label }}
        </button>
      </div>
      <span class="text-caption text-foreground flex-1">{{ skill.label }}</span>
      <span class="text-label text-muted-foreground shrink-0">
        {{ skillBonus(skill.key) }}
      </span>
    </div>
  </div>

  <!-- Tool Proficiencies -->
  <p class="text-label-lg font-semibold text-muted-foreground uppercase mt-4">
    Tool Proficiencies
  </p>
  <TagPickerInput
    :model-value="form.tool_proficiencies"
    :groups="TOOL_PROFICIENCY_GROUPS"
    placeholder="Search tools…"
    variant="primary"
    @update:model-value="patch({ tool_proficiencies: $event })"
  />

  <!-- Languages -->
  <p class="text-label-lg font-semibold text-muted-foreground uppercase mt-3">
    Languages
  </p>
  <TagPickerInput
    :model-value="form.languages"
    :groups="LANGUAGE_GROUPS"
    placeholder="Search languages…"
    @update:model-value="patch({ languages: $event })"
  />
</template>

<script setup lang="ts">
import TagPickerInput from "@/components/common/controls/TagPickerInput.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { SKILLS } from "@/types/party.types";
import { TOOL_PROFICIENCY_GROUPS, LANGUAGE_GROUPS } from "@/lib/proficiency-lists";
import type { ProficienciesFormSlice } from "./partyMemberForm.types";
import type { SkillCheckSource } from "@/rules/skillCheck";
import type { PartyMember, SkillProfLevel, SaveKey, SkillProficiencies } from "@/types/party.types";

const SAVE_STATS = [
  { key: "str" as SaveKey, label: "Strength" },
  { key: "dex" as SaveKey, label: "Dexterity" },
  { key: "con" as SaveKey, label: "Constitution" },
  { key: "int" as SaveKey, label: "Intelligence" },
  { key: "wis" as SaveKey, label: "Wisdom" },
  { key: "cha" as SaveKey, label: "Charisma" },
];

const PROF_LEVELS: { value: SkillProfLevel; label: string }[] = [
  { value: "none", label: "–" },
  { value: "proficient", label: "P" },
  { value: "expertise", label: "E" },
];

const { form, profBonus, bonus, saves } = defineProps<{
  form: ProficienciesFormSlice;
  profBonus: number;
  /** The saving throws from what is being typed, with what the saved character's features, gear and rules add. */
  saves: (source: SkillCheckSource & Pick<PartyMember, "saving_throw_proficiencies">) => Record<SaveKey, { bonus: number }> | undefined;
  /** A skill's bonus from what is being typed, with what the saved character's features, gear and rules add. */
  bonus: (skill: keyof SkillProficiencies, source: SkillCheckSource) => number;
}>();

const emit = defineEmits<{
  "update:form": [patch: Partial<ProficienciesFormSlice>];
}>();

function patch(p: Partial<ProficienciesFormSlice>) {
  emit("update:form", p);
}

function setSkillProf(key: keyof ProficienciesFormSlice["skill_proficiencies"], val: SkillProfLevel) {
  patch({ skill_proficiencies: { ...form.skill_proficiencies, [key]: val } });
}

function skillBonus(key: keyof ProficienciesFormSlice["skill_proficiencies"]): string {
  const total = bonus(key, { ...form, proficiency_bonus: profBonus });
  return (total >= 0 ? "+" : "") + total;
}

function toggleSave(key: SaveKey) {
  const current = [...form.saving_throw_proficiencies];
  const idx = current.indexOf(key);
  if (idx >= 0) current.splice(idx, 1);
  else current.push(key);
  patch({ saving_throw_proficiencies: current });
}

function saveBonus(key: SaveKey): string {
  const source = { ...form, proficiency_bonus: profBonus, saving_throw_proficiencies: form.saving_throw_proficiencies };
  const total = saves(source)?.[key].bonus ?? 0;
  return (total >= 0 ? "+" : "") + total;
}
</script>
