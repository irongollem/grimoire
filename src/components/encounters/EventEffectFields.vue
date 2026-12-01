<template>
  <div class="flex flex-col gap-2" data-testid="event-effect-fields">
    <AppSelect v-model="targets" size="body" block aria-label="Who it lands on">
      <option v-for="(label, key) in TARGET_LABELS" :key="key" :value="key">{{ label }}</option>
    </AppSelect>
    <div class="flex flex-wrap items-center gap-2">
      <AppSelect v-model="saveAbility" size="body" :block="false" aria-label="Saving throw">
        <option value="">No save</option>
        <option v-for="stat in SAVE_STATS" :key="stat.key" :value="stat.key">{{ stat.label }} save</option>
      </AppSelect>
      <template v-if="saveAbility !== ''">
        <AppInput v-model.number="saveDc" type="number" size="body" tone="card" :block="false" min="1" max="30" class="w-20" aria-label="Save DC" />
        <span class="text-caption text-muted-foreground">DC. Players roll their own; you roll for the rest.</span>
      </template>
    </div>
    <p v-if="saveAbility === ''" class="text-caption text-muted-foreground">It lands on everyone it names once you say so.</p>
    <PassiveListEditor v-model:effects="effects" add-label="Add a rule" />
  </div>
</template>

<script setup lang="ts">
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import PassiveListEditor from "@/components/features/mechanics/PassiveListEditor.vue";
import { SAVE_STATS } from "@/rules/characterCreation";
import type { AbilityKey, PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EventTargets } from "@/types/encounter.types";
import { TARGET_LABELS } from "./eventEffects";

/** The "Put rules on creatures" half of an event's action: who, an optional save, and the rules themselves. */
const targets = defineModel<EventTargets>("targets", { required: true });
const saveAbility = defineModel<AbilityKey | "">("saveAbility", { required: true });
const saveDc = defineModel<number>("saveDc", { required: true });
const effects = defineModel<PassiveEffect[]>("effects", { required: true });
</script>
