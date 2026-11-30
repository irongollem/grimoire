<template>
  <ListEditor
    :items="effects"
    item-label="Effect"
    :add-label="addLabel"
    @add="emit('update:effects', [...effects, newPassive('d20_mode')])"
    @remove="(i) => emit('update:effects', effects.filter((_, j) => j !== i))"
  >
    <template #default="{ item: effect, index }">
      <PassiveFields :effect="effect" :item="item" @update:effect="(p) => emit('update:effects', effects.map((x, j) => (j === index ? p : x)))" />
    </template>
  </ListEditor>
</template>

<script setup lang="ts">
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import ListEditor from "./ListEditor.vue";
import PassiveFields from "./PassiveFields.vue";
import { newPassive } from "./passiveKinds";

/**
 * A list of passive effects, numbered, with an add button: the one editor for "what it does just by being held", whether the
 * holder is a feature (`MechanicsEditor`) or an item (`item`: its effects can ask for attunement and work without being worn).
 */
const { effects, addLabel = "Add another effect", item = false } = defineProps<{ effects: readonly PassiveEffect[]; addLabel?: string; item?: boolean }>();
const emit = defineEmits<{ "update:effects": [value: PassiveEffect[]] }>();
</script>
