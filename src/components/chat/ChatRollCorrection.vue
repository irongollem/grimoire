<template>
  <div v-if="roll.correction" class="inline-flex">
    <AppButton
      variant="link"
      size="xs"
      class="max-md:min-h-11"
      label="Undo correction"
      :disabled="busy"
      @click="undo"
    />
  </div>
  <div v-else-if="pending" class="mt-1 flex items-center gap-2" data-testid="roll-correction-face">
    <AppInput
      v-model="face"
      type="number"
      size="sm"
      :block="false"
      class="w-20"
      :placeholder="`1-${sides}`"
      aria-label="The new die"
    />
    <AppButton variant="primary" size="sm" class="max-md:min-h-11" label="Apply" :disabled="busy || !faceValid" @click="applyTyped" />
    <AppButton variant="ghost" size="sm" class="max-md:min-h-11" label="Cancel" @click="pending = null" />
  </div>
  <MenuPopover v-else-if="choices.length" label="Correct this roll">
    <template #trigger="{ toggle, open }">
      <AppButton
        variant="link"
        size="xs"
        class="max-md:min-h-11"
        label="Correct this roll"
        :icon-right="IconChevronDown"
        aria-haspopup="menu"
        :aria-expanded="open"
        @click="toggle"
      />
    </template>
    <template #default="{ close }">
      <AppButton
        v-for="choice in choices"
        :key="choice.key"
        variant="menu"
        size="md"
        block
        class="rounded-none"
        role="menuitem"
        :label="choice.label"
        @click="pick(choice.key, close)"
      />
    </template>
  </MenuPopover>
</template>

<script setup lang="ts">
/**
 * The DM's "Correct this roll" on a d20 card (#1437 t11, frame "After the roll").
 * Lists only the options that would change this pool; a server roll lists none
 * that need a die the server never threw; a typed (manual) card asks for that
 * die inline. The parent shows it to the DM only.
 */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import MenuPopover from "@/components/common/overlays/MenuPopover.vue";
import { useRollCorrection } from "@/composables/campaign/useRollCorrection";
import { ALL_DICE } from "@/lib/dice/dice";
import { NORMAL_ROLL, type RollModeKey } from "@/lib/dice/diceRules";
import { needsNewDie, optionChangesPool } from "@/lib/dice/rescore";
import { IconChevronDown } from "@/lib/icons";
import { activeDiceRules } from "@/systems/registry";
import type { RollMetadata } from "@/types/chat.types";

const { messageId, roll, serverRolled = false } = defineProps<{
  messageId: string;
  roll: RollMetadata;
  serverRolled?: boolean;
}>();

const { busy, correctRoll, undoRollCorrection } = useRollCorrection();

const choices = computed(() => {
  const thrown = roll.thrown;
  if (!thrown || roll.isDamage) return [];
  const rules = activeDiceRules();
  const all = [
    ...rules.options.map((o) => ({ key: o.key, label: `${o.label} applies too` })),
    ...(rules.options.length > 0 ? [{ key: NORMAL_ROLL, label: "Roll it straight" }] : []),
  ];
  return all.filter(
    (c) => optionChangesPool(rules, thrown, c.key) && !(serverRolled && needsNewDie(rules, thrown, c.key)),
  );
});

/** The option waiting on a die the DM types, for a manual card. */
const pending = ref<RollModeKey | null>(null);
const face = ref<number | string>("");
// A manual card's die size: the one the option reads more of (5e: the d20).
const sides = computed(() => {
  const counts = roll.thrown?.counts ?? {};
  const rules = activeDiceRules();
  return ALL_DICE.find((s) => (counts[s] ?? 0) > 0 && rules.optionAppliesTo(s)) ?? 20;
});
const faceValid = computed(() => {
  const n = Number(face.value);
  return face.value !== "" && Number.isInteger(n) && n >= 1 && n <= sides.value;
});

function message() {
  return { id: messageId, metadata: roll };
}

async function pick(key: RollModeKey, close: (refocus: boolean) => void) {
  close(true);
  const thrown = roll.thrown;
  if (roll.manual && thrown && needsNewDie(activeDiceRules(), thrown, key)) {
    pending.value = key;
    face.value = "";
    return;
  }
  await correctRoll(message(), key);
}

async function applyTyped() {
  if (pending.value === null || !faceValid.value) return;
  if (await correctRoll(message(), pending.value, Number(face.value))) pending.value = null;
}

async function undo() {
  await undoRollCorrection(messageId);
}
</script>
