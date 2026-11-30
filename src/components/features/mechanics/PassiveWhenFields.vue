<template>
  <fieldset class="flex flex-col gap-2">
    <legend class="block text-eyebrow text-muted-foreground mb-1.5">Only while (nothing set means always)</legend>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <MechField label="Armor">
        <AppSelect :model-value="when?.armor ?? ''" tone="card" size="body" weight="normal" block @update:model-value="emit('update:when', 'armor', blank($event))">
          <option value="">Doesn't matter</option>
          <option v-for="o in ARMOR_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </AppSelect>
      </MechField>
      <MechField label="Shield">
        <AppSelect :model-value="shield" tone="card" size="body" weight="normal" block @update:model-value="emit('update:when', 'shield', $event === 'yes' ? true : $event === 'no' ? false : undefined)">
          <option value="">Either</option>
          <option value="yes">Carrying one</option>
          <option value="no">Not carrying one</option>
        </AppSelect>
      </MechField>
      <MechField label="Rules">
        <AppSelect :model-value="when?.ruleset ?? ''" tone="card" size="body" weight="normal" block @update:model-value="emit('update:when', 'ruleset', blank($event))">
          <option value="">Both editions</option>
          <option value="2014">2014 only</option>
          <option value="2024">2024 only</option>
        </AppSelect>
      </MechField>
      <MechField label="A toggle is on" hint="The toggle's key.">
        <AppInput :model-value="toggleDraft" tone="card" size="body" placeholder="raging" @update:model-value="onName('toggle', String($event))" />
      </MechField>
      <MechField label="The bearer is">
        <AppInput :model-value="conditionDraft" tone="card" size="body" placeholder="Poisoned" @update:model-value="onName('condition', String($event))" />
      </MechField>
    </div>
    <!-- An item's own conditions: whether the one carrying it must be attuned, and whether it must be worn at all. -->
    <div v-if="item" class="flex flex-col gap-2">
      <AppCheckbox :model-value="when?.attuned === true" label="Needs attunement" label-role="caption" @update:model-value="emit('update:when', 'attuned', $event ? true : undefined)" />
      <AppCheckbox :model-value="when?.equipped === false" label="Works without being worn" label-role="caption" @update:model-value="emit('update:when', 'equipped', $event ? false : undefined)" />
    </div>
  </fieldset>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { When } from "@/systems/dnd5e/engine/effects.types";
import MechField from "./MechField.vue";
import { ARMOR_OPTIONS, blankToUndefined } from "./passiveKinds";

/**
 * The `when` of an effect: the facts about the bearer under which it holds. `item` adds what only an item effect can ask: that
 * the bearer is attuned to it, and that it works from the pack (an Ioun stone orbits you rather than being worn).
 */
const { when, item = false } = defineProps<{ when?: When; item?: boolean }>();
const emit = defineEmits<{ "update:when": [key: keyof When, value: When[keyof When]] }>();

const shield = computed(() => (when?.shield === undefined ? "" : when.shield ? "yes" : "no"));
const blank = blankToUndefined;

/**
 * The names are kept here as typed, so the space in "Heavily Encumbered" is not trimmed away before the next word;
 * the effect gets the trimmed text, and the draft is replaced only when the stored value changes from outside.
 */
const toggleDraft = ref(when?.toggle ?? "");
const conditionDraft = ref(when?.condition ?? "");
watch(() => when?.toggle, (next) => { if ((next ?? "") !== toggleDraft.value.trim()) toggleDraft.value = next ?? ""; });
watch(() => when?.condition, (next) => { if ((next ?? "") !== conditionDraft.value.trim()) conditionDraft.value = next ?? ""; });

function onName(key: "toggle" | "condition", text: string) {
  (key === "toggle" ? toggleDraft : conditionDraft).value = text;
  emit("update:when", key, text.trim());
}
</script>
