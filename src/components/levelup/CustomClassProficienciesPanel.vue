<template>
  <section class="rounded-lg border border-border bg-card p-4 space-y-4">
    <h2 class="text-label-lg uppercase text-muted-foreground">Proficiencies</h2>

    <!-- Saving throws -->
    <div>
      <label class="block text-eyebrow text-muted-foreground mb-2">SAVING THROWS</label>
      <div class="flex flex-wrap gap-2">
        <AppCheckbox
          v-for="st in SAVE_KEYS"
          :key="st.key"
          :model-value="savingThrows.includes(st.key)"
          :label="st.label"
          class="gap-1.5"
          @update:model-value="toggleSave(st.key)"
        />
      </div>
    </div>

    <!-- Armor -->
    <div>
      <label class="block text-eyebrow text-muted-foreground mb-1.5">ARMOR PROFICIENCIES</label>
      <TagInput :model-value="armorProficiencies" placeholder="e.g. Light armor, Shields…" @update:model-value="emit('update:armorProficiencies', $event)" />
    </div>

    <!-- Weapons -->
    <div>
      <label class="block text-eyebrow text-muted-foreground mb-1.5">WEAPON PROFICIENCIES</label>
      <TagInput :model-value="weaponProficiencies" placeholder="e.g. Simple weapons, Firearms…" @update:model-value="emit('update:weaponProficiencies', $event)" />
    </div>

    <!-- Skills a first-class character picks -->
    <div>
      <label class="block text-eyebrow text-muted-foreground mb-1.5" :for="countId">SKILL PICKS</label>
      <div class="flex items-center gap-2">
        <AppInput
          :id="countId"
          :model-value="String(skillChoiceCount)"
          type="number"
          inputmode="numeric"
          min="0"
          max="18"
          tone="card"
          size="body-xs"
          class="w-20"
          aria-label="How many skills the class chooses"
          @update:model-value="setCount"
        />
        <span class="text-caption text-muted-foreground">skills, chosen from the ticked ones (any skill when none is ticked)</span>
      </div>
      <div class="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5" data-testid="class-skill-list">
        <AppCheckbox
          v-for="skill in SKILLS"
          :key="skill.key"
          :model-value="skillChoices.includes(skill.key)"
          :label="skill.label"
          @update:model-value="toggleSkill(skill.key)"
        />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import TagInput from "@/components/common/controls/TagInput.vue";
import { useId } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { SKILLS } from "@/types/party.types";

const SAVE_KEYS = [
  { key: "Strength",     label: "STR" },
  { key: "Dexterity",   label: "DEX" },
  { key: "Constitution", label: "CON" },
  { key: "Intelligence", label: "INT" },
  { key: "Wisdom",       label: "WIS" },
  { key: "Charisma",     label: "CHA" },
] as const;

const countId = useId();

const { savingThrows, armorProficiencies, weaponProficiencies, skillChoiceCount, skillChoices } = defineProps<{
  savingThrows: string[];
  armorProficiencies: string[];
  weaponProficiencies: string[];
  /** How many skills the class lets a character choose. */
  skillChoiceCount: number;
  /** The skills it chooses from; empty means any skill. */
  skillChoices: string[];
}>();

const emit = defineEmits<{
  "update:savingThrows": [value: string[]];
  "update:armorProficiencies": [value: string[]];
  "update:weaponProficiencies": [value: string[]];
  "update:skillChoiceCount": [value: number];
  "update:skillChoices": [value: string[]];
}>();

function setCount(value: string) {
  const n = Math.trunc(Number(value));
  if (Number.isFinite(n)) emit("update:skillChoiceCount", Math.min(18, Math.max(0, n)));
}

function toggleSkill(key: string) {
  emit("update:skillChoices", skillChoices.includes(key) ? skillChoices.filter((k) => k !== key) : [...skillChoices, key]);
}

function toggleSave(key: string) {
  const next = savingThrows.includes(key)
    ? savingThrows.filter(k => k !== key)
    : [...savingThrows, key];
  emit("update:savingThrows", next);
}
</script>
