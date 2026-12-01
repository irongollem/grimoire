<template>
  <ItemEditorCard title="Armor magic" hint="what it does to the armor it is made from" :gap="3">
    <div class="flex flex-col gap-2">
      <AppCheckbox :model-value="magic.no_stealth_disadvantage === true" label="No disadvantage on Stealth" label-role="caption" @update:model-value="update({ no_stealth_disadvantage: $event === true ? true : undefined })" />
      <AppCheckbox :model-value="magic.no_strength === true" label="No Strength requirement" label-role="caption" @update:model-value="update({ no_strength: $event === true ? true : undefined })" />
      <label class="flex flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">More Dexterity let through</span>
        <AppInput :model-value="magic.dex ?? ''" type="number" min="1" max="10" tone="filled" size="body" @update:model-value="setDex($event)" />
      </label>
    </div>
    <ul v-if="errors.length > 0" role="alert" class="list-disc list-inside text-caption text-destructive">
      <li v-for="e in errors" :key="e">{{ e }}</li>
    </ul>
  </ItemEditorCard>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import ItemEditorCard from "@/components/items/ItemEditorCard.vue";
import type { ArmorMagic, ItemMechanics } from "@/types/itemRules.types";

/**
 * What an entry that comes on bases does to the armor it is made from (#1359): mithral asks for no Strength and gives no disadvantage
 * on Stealth. Whatever is emptied is left out, and an empty one leaves `armor` out of the mechanics.
 */
const { mechanics, errors = [] } = defineProps<{ mechanics: ItemMechanics; errors?: readonly string[] }>();
const emit = defineEmits<{ "update:mechanics": [value: ItemMechanics] }>();

const magic = computed<ArmorMagic>(() => (mechanics.armor === undefined ? {} : mechanics.armor));

function setDex(value: unknown) {
  const text = String(value).trim();
  update({ dex: text === "" || Number(text) === 0 ? undefined : Number(text) });
}

function update(change: { [K in keyof ArmorMagic]?: ArmorMagic[K] | undefined }) {
  const next: Record<string, unknown> = { ...magic.value, ...change };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  const { armor: _replaced, ...rest } = mechanics;
  emit("update:mechanics", Object.keys(next).length === 0 ? rest : { ...rest, armor: next as ArmorMagic });
}
</script>
