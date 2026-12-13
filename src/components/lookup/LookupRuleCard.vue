<template>
  <p class="whitespace-pre-line text-body text-foreground">{{ text }}</p>
</template>

<script setup lang="ts">
/** A condition's rules, in the edition the table plays. */
import { computed } from "vue";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { getConditionDescription } from "@/rules/conditions";

const { name, level } = defineProps<{ name: string; level?: number }>();

const { ruleset } = useTableRuleset();
const text = computed(() => getConditionDescription(name, ruleset.value, level));
</script>
