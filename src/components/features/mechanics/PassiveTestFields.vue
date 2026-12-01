<template>
  <div class="flex flex-col gap-3">
    <AppSelect :model-value="test.roll" tone="card" size="body" weight="normal" block @update:model-value="setRoll($event)">
      <option v-for="o in ROLL_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
    </AppSelect>

    <div v-if="test.roll === 'attack'" class="grid grid-cols-1 sm:grid-cols-4 gap-2">
      <MechField label="Delivery">
        <AppSelect :model-value="test.delivery ?? ''" tone="card" size="body" weight="normal" block @update:model-value="setPart('delivery', blankToUndefined($event))">
          <option value="">Either</option>
          <option value="melee">Melee</option>
          <option value="ranged">Ranged</option>
        </AppSelect>
      </MechField>
      <MechField label="Made with">
        <AppSelect :model-value="test.with ?? ''" tone="card" size="body" weight="normal" block @update:model-value="setPart('with', blankToUndefined($event))">
          <option value="">Anything</option>
          <option value="weapon">A weapon</option>
          <option value="spell">A spell</option>
          <option value="unarmed">Unarmed</option>
        </AppSelect>
      </MechField>
      <MechField label="Kind of weapon" hint="What the weapon is, not how the attack is made: a thrown dagger is a melee weapon.">
        <AppSelect :model-value="test.weapon ?? ''" tone="card" size="body" weight="normal" block @update:model-value="setPart('weapon', blankToUndefined($event))">
          <option value="">Any</option>
          <option value="melee">Melee weapon</option>
          <option value="ranged">Ranged weapon</option>
        </AppSelect>
      </MechField>
      <MechField label="Attacker's distance">
        <AppSelect :model-value="distance" tone="card" size="body" weight="normal" block @update:model-value="setPart('within_five_feet', $event === 'near' ? true : $event === 'far' ? false : undefined)">
          <option value="">Any</option>
          <option value="near">Within 5 ft</option>
          <option value="far">Farther than 5 ft</option>
        </AppSelect>
      </MechField>
    </div>

    <template v-if="test.roll === 'check' || test.roll === 'save'">
      <fieldset class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">Only these abilities (none ticked means any)</legend>
        <div class="flex flex-wrap gap-x-4 gap-y-2">
          <AppCheckbox
            v-for="a in ABILITY_KEYS"
            :key="a"
            :model-value="(test.abilities ?? []).includes(a)"
            :label="ABILITY_LABELS[a]"
            label-role="caption"
            @update:model-value="setPart('abilities', toggleInList(test.abilities, a, $event, ABILITY_KEYS))"
          />
        </div>
      </fieldset>
    </template>

    <template v-if="test.roll === 'check'">
      <fieldset class="flex flex-col gap-2">
        <legend class="block text-eyebrow text-muted-foreground mb-1.5">Only these skills (none ticked means any)</legend>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
          <AppCheckbox
            v-for="s in SKILLS"
            :key="s.key"
            :model-value="(test.skills ?? []).includes(s.key)"
            :label="s.label"
            label-role="caption"
            @update:model-value="setPart('skills', toggleInList(test.skills, s.key, $event, SKILL_KEYS))"
          />
        </div>
      </fieldset>
      <AppCheckbox :model-value="test.unproficient_only === true" label="Only when the character is not proficient (Jack of All Trades)" label-role="caption" @update:model-value="setPart('unproficient_only', $event ? true : undefined)" />
      <AppCheckbox :model-value="test.skill_only === true" label="Only a check made with a skill (not a plain ability check or initiative)" label-role="caption" @update:model-value="setPart('skill_only', $event ? true : undefined)" />
    </template>

    <MechField v-if="test.roll === 'save'" label="Saves against" hint="Names separated by commas, like frightened, poison, magic. Blank means any.">
      <PassiveStrings :names="test.against ?? []" placeholder="frightened, poison" @update:names="setPart('against', $event)" />
    </MechField>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { D20Test } from "@/systems/dnd5e/engine/effects.types";
import { ABILITY_KEYS, ABILITY_LABELS } from "@/types/card.types";
import { SKILLS } from "@/types/party.types";
import MechField from "./MechField.vue";
import PassiveStrings from "./PassiveStrings.vue";
import { blankToUndefined, ROLL_OPTIONS, testOfRoll, toggleInList, withTestPart } from "./passiveKinds";

/** Which d20 Tests an effect covers: the roll, then the parts that roll has. */
const { test } = defineProps<{ test: D20Test }>();
const emit = defineEmits<{ "update:test": [value: D20Test] }>();

const SKILL_KEYS = SKILLS.map((s) => s.key);
const distance = computed(() => (test.roll !== "attack" || test.within_five_feet === undefined ? "" : test.within_five_feet ? "near" : "far"));

function setRoll(roll: D20Test["roll"]) {
  if (roll !== test.roll) emit("update:test", testOfRoll(roll, test));
}

function setPart(key: string, value: unknown) {
  emit("update:test", withTestPart(test, key, value));
}
</script>
