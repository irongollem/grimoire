<template>
  <div class="space-y-4">
    <p class="text-body text-muted-foreground italic">
      Choose your starting loadout. Items linked to your vault are added with full stats; unrecognised names are added as
      text entries you can link later.
    </p>

    <!-- Class equipment choice -->
    <div v-if="classEquipmentPack" class="space-y-3">
      <p class="text-label-lg font-semibold text-muted-foreground">
        {{ savedClassName.toUpperCase() }} STARTING EQUIPMENT
      </p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          v-for="key in (['a', 'b'] as const)" :key="key" type="button"
          class="rounded-lg border text-left transition-all p-3 space-y-2"
          :class="classEquipmentChoice === key
            ? 'border-primary ring-1 ring-primary bg-primary/5'
            : 'border-border bg-card hover:border-primary/40'"
          @click="classEquipmentChoice = key">
          <p class="text-caption font-semibold text-foreground">
            {{ key === 'a' ? 'Choice A' : 'Choice B' }}
            <span class="font-fell font-normal text-muted-foreground ml-1">· {{ classEquipmentPack[key].label }}</span>
          </p>
          <ul class="space-y-0.5">
            <li
              v-for="item in classEquipmentPack[key].items" :key="item.name + (item.quantity ?? 1)"
              class="text-caption text-foreground flex items-center gap-1.5">
              <span class="text-primary/60 shrink-0">·</span>
              <span v-if="(item.quantity ?? 1) > 1" class="text-muted-foreground">{{ item.quantity }}×</span>
              {{ item.name }}
            </li>
          </ul>
        </button>
      </div>
      <AppCheckbox
        v-model="importClassEquipment"
        align="start"
        label-role="caption"
        label="Add selected loadout to my inventory automatically."
      />
    </div>

    <div v-else class="rounded-lg border border-border bg-card p-3">
      <p class="text-body text-muted-foreground italic">
        <template v-if="savedClassName">No standard equipment defined for {{ savedClassName }}.</template>
        <template v-else>Your character has no class yet, so there is no class loadout.</template>
      </p>
    </div>

    <!-- The background's equipment was chosen, and granted, when the Background step saved the character -->
    <div v-if="selectedBg?.equipment" class="rounded-lg border border-border bg-card p-3 space-y-1">
      <p class="text-label-lg font-semibold text-muted-foreground">BACKGROUND EQUIPMENT</p>
      <p class="text-body text-foreground">
        <template v-if="importBackgroundEquipment && backgroundEquipmentItems.length">
          {{ backgroundEquipmentItems.join(", ") }}, chosen with your background.
        </template>
        <template v-else>None added from your background.</template>
      </p>
    </div>

    <div v-if="!classEquipmentPack && !selectedBg?.equipment"
      class="rounded-lg border border-tone-caution/30 bg-tone-caution/5 p-3 flex items-start gap-2">
      <span class="text-ink-caution shrink-0 mt-0.5">⚡</span>
      <p class="text-body text-ink-caution ">
        No starting equipment. Continue and add gear manually.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import type { CharacterCreationForm } from "@/composables/party/useCharacterCreationForm";

const { form } = defineProps<{ form: CharacterCreationForm }>();

const {
  savedClassName,
  classEquipmentPack,
  classEquipmentChoice,
  importClassEquipment,
  selectedBg,
  importBackgroundEquipment,
  backgroundEquipmentItems,
} = form;
</script>
