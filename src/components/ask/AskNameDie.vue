<template>
  <AppButton
    variant="outline"
    size="icon-sm"
    :icon="IconDiceRoll"
    aria-label="Roll a name"
    :tooltip="off ?? 'Roll a name'"
    :disabled="off !== null"
    data-testid="ask-name-die"
    @click="press"
  />
</template>

<script setup lang="ts">
/**
 * The die beside the NPC card's Name field (#1449, design frames 02 and 03): one name from the culture the card's
 * Species and Where they stand lead to. Not an AI control: it costs nothing and shows at every AI stop. A press
 * replaces whatever is in the field; the DM asked for a name.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import { useNameDie } from "@/composables/names/useNameDie";
import { IconDiceRoll } from "@/lib/icons";

const { inputs } = defineProps<{ inputs: Readonly<Record<string, unknown>> }>();
const emit = defineEmits<{ roll: [name: string] }>();

const { off, roll } = useNameDie(() => inputs);

function press() {
  const name = roll();
  if (name !== null) emit("roll", name);
}
</script>
