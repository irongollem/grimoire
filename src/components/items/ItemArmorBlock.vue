<template>
  <ItemEditorCard title="Defense" :gap="3">
    <template v-if="kind === 'shield'">
      <label class="flex flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Armor class it adds</span>
        <AppInput :model-value="shieldBonus" type="number" min="-10" max="20" tone="filled" size="body" placeholder="e.g. 2" @update:model-value="setShieldBonus($event)" />
      </label>
    </template>

    <template v-else>
      <label class="flex flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Armor</span>
        <AppSelect :model-value="presetKey" tone="filled" size="body" weight="normal" block @update:model-value="choosePreset($event)">
          <option value="">Choose its armor type</option>
          <option v-for="p in ARMOR_PRESETS" :key="p.key" :value="p.key">{{ p.label }}</option>
          <option :value="CUSTOM_ARMOR">Something else</option>
        </AppSelect>
      </label>

      <div v-if="bodyArmor" class="grid grid-cols-2 gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-eyebrow text-muted-foreground">Category</span>
          <AppSelect :model-value="bodyArmor.category" tone="filled" size="body" weight="normal" block @update:model-value="setBody({ category: $event as ArmorCategory })">
            <option v-for="c in ARMOR_CATEGORIES" :key="c" :value="c">{{ CATEGORY_LABELS[c] }}</option>
          </AppSelect>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-eyebrow text-muted-foreground">Base armor class</span>
          <AppInput :model-value="bodyArmor.base" type="number" min="0" max="40" tone="filled" size="body" @update:model-value="setBody({ base: Number($event) })" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-eyebrow text-muted-foreground">Dexterity bonus</span>
          <AppSelect :model-value="dexMode" tone="filled" size="body" weight="normal" block @update:model-value="setDexMode($event)">
            <option value="full">All of it</option>
            <option value="capped">Up to a limit</option>
            <option value="none">None</option>
          </AppSelect>
        </label>
        <label v-if="dexMode === 'capped'" class="flex flex-col gap-1">
          <span class="text-eyebrow text-muted-foreground">Dexterity limit</span>
          <AppInput :model-value="typeof bodyArmor.dex === 'number' ? bodyArmor.dex : 0" type="number" min="0" max="10" tone="filled" size="body" @update:model-value="setBody({ dex: Number($event) })" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-eyebrow text-muted-foreground">Strength it asks <span class="normal-case font-fell font-normal text-muted-foreground/60">(optional)</span></span>
          <AppInput :model-value="bodyArmor.strength ?? ''" type="number" min="1" max="30" tone="filled" size="body" @update:model-value="setStrength($event)" />
        </label>
        <AppCheckbox class="self-end" :model-value="bodyArmor.stealth_disadvantage === true" label="Disadvantage on Stealth" label-role="caption" @update:model-value="setBody({ stealth_disadvantage: $event ? true : undefined })" />
      </div>
    </template>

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
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { ARMOR_CATEGORIES, type ArmorCategory, type ItemArmor, type ItemBodyArmor } from "@/types/itemRules.types";
import type { ItemType } from "@/types/item.types";
import { ARMOR_PRESETS, armorKindOf, armorOfType, CUSTOM_ARMOR, presetKeyOf } from "./itemArmorDraft";

/**
 * The structured armour of an item (#911 wave 5b): a standard armour fills the fields, which can then be changed; a shield is
 * the armor class it adds. Which of the two shows follows the item's type. Nothing here is text the rules read: the armour is
 * the fields. `errors` are `parseItemArmor`'s, computed by the owner of the draft.
 */
const { itemType, armor, errors = [] } = defineProps<{ itemType: ItemType; armor: ItemArmor | null; errors?: readonly string[] }>();
const emit = defineEmits<{ "update:armor": [value: ItemArmor | null] }>();

const CATEGORY_LABELS: Record<ArmorCategory, string> = { light: "Light", medium: "Medium", heavy: "Heavy" };

const kind = computed(() => armorKindOf(itemType));
const held = computed(() => armorOfType(itemType, armor));
const bodyArmor = computed<ItemBodyArmor | null>(() => (held.value !== null && held.value.kind === "body" ? held.value : null));
// Empty until a number is given: a shield that shows 2 but saves nothing would be a number the rules never saw.
const shieldBonus = computed(() => (held.value !== null && held.value.kind === "shield" ? held.value.bonus : ""));
const presetKey = computed(() => presetKeyOf(held.value));
const dexMode = computed(() => (bodyArmor.value === null ? "full" : typeof bodyArmor.value.dex === "number" ? "capped" : bodyArmor.value.dex));

function choosePreset(key: string) {
  if (key === "") return emit("update:armor", null);
  if (key === CUSTOM_ARMOR) return emit("update:armor", bodyArmor.value ?? { kind: "body", category: "light", base: 10, dex: "full" });
  const preset = ARMOR_PRESETS.find((p) => p.key === key);
  if (preset) emit("update:armor", { ...preset.armor });
}

/** The armour with some fields changed; a field set to `undefined` is removed. */
function setBody(change: Partial<ItemBodyArmor>) {
  if (bodyArmor.value === null) return;
  const next: Record<string, unknown> = { ...bodyArmor.value, ...change };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  emit("update:armor", next as unknown as ItemBodyArmor);
}

function setDexMode(mode: string) {
  setBody({ dex: mode === "capped" ? 2 : mode === "none" ? "none" : "full" });
}

function setStrength(value: unknown) {
  setBody({ strength: String(value).trim() === "" ? undefined : Number(value) });
}

function setShieldBonus(value: unknown) {
  emit("update:armor", String(value).trim() === "" ? null : { kind: "shield", bonus: Number(value) });
}
</script>
