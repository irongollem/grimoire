<template>
  <div class="flex flex-col gap-1">
    <span class="text-label-lg text-muted-foreground uppercase">While it lasts <span class="normal-case font-fell font-normal text-muted-foreground">(optional)</span></span>
    <p class="text-caption text-muted-foreground">What the spell does to its target for as long as it lasts: a speed, a sense, a resistance. After a cast, the caster is asked whom it is on, and the sheet follows it until it ends.</p>
    <PassiveListEditor :effects="effects" add-label="Add an effect" @update:effects="emit('update:effects', $event)" />
  </div>
</template>

<script setup lang="ts">
import PassiveListEditor from "@/components/features/mechanics/PassiveListEditor.vue";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

/** The spell's `while_active` (#911 wave 10), edited as a trait's effects are. */
defineProps<{ effects: readonly PassiveEffect[] }>();
const emit = defineEmits<{ "update:effects": [value: PassiveEffect[]] }>();
</script>
