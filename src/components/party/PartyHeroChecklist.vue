<template>
  <fieldset class="flex flex-col gap-1.5">
    <legend class="text-eyebrow text-muted-foreground mb-1">Heroes</legend>
    <AppCheckbox
      v-for="hero in heroes"
      :key="hero.id"
      v-model="picked"
      :value="hero.id"
      :disabled="hero.note !== undefined"
      :label="hero.note === undefined ? hero.name || 'Unnamed' : `${hero.name || 'Unnamed'} (${hero.note})`"
    />
  </fieldset>
</template>

<script setup lang="ts">
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";

/** Which heroes a party-wide action is for. A hero with a `note` cannot be picked, and the note says why. */
const { heroes } = defineProps<{ heroes: readonly { id: string; name: string; note?: string }[] }>();
const picked = defineModel<string[]>({ required: true });
</script>
