<template>
  <ItemEditorCard title="Effects" hint="what it does while worn" :gap="3">
    <PassiveListEditor :effects="mechanics.passive === undefined ? [] : mechanics.passive" item add-label="Add an effect" @update:effects="set($event)" />
    <ul v-if="errors.length > 0" role="alert" class="list-disc list-inside text-caption text-destructive">
      <li v-for="e in errors" :key="e">{{ e }}</li>
    </ul>
  </ItemEditorCard>
</template>

<script setup lang="ts">
import ItemEditorCard from "@/components/items/ItemEditorCard.vue";
import PassiveListEditor from "@/components/features/mechanics/PassiveListEditor.vue";
import type { ItemMechanics } from "@/types/itemRules.types";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

/**
 * What an item does while held, as the same effects a feature has (#911 wave 5b): a bonus, an advantage, a defense. Each can ask
 * that the bearer is attuned and can say it works without being worn. `errors` are `parseItemMechanics`', computed by the owner
 * of the draft; an item with an unreadable effect is not saved, because half its magic is worse than none.
 */
const { mechanics, errors = [] } = defineProps<{ mechanics: ItemMechanics; errors?: readonly string[] }>();
const emit = defineEmits<{ "update:mechanics": [value: ItemMechanics] }>();

function set(passive: PassiveEffect[]) {
  // The weapon's own magic is another block's: replacing the whole value here would drop it.
  const { passive: _replaced, ...rest } = mechanics;
  emit("update:mechanics", passive.length === 0 ? rest : { ...rest, passive });
}
</script>
