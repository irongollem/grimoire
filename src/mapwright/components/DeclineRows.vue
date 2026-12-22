<template>
  <ChoiceRow :row="declineRow" :disabled="disabled" />
  <ChoiceRow v-if="decline !== 'none'" :row="causeRow" :disabled="disabled" />
</template>

<script setup lang="ts">
/** How far a place has fallen and why (#1456): the two rows the town and the land screens share. The cause is asked only once something has fallen. */
import { computed } from "vue";
import ChoiceRow, { choiceOptions, type Choice } from "@/mapwright/components/ChoiceRow.vue";
import { DECLINE_CAUSES, DECLINES, type Decline, type DeclineCause } from "@/mapwright/public/ink";

const { decline, cause, disabled = false } = defineProps<{
  decline: Decline;
  cause: DeclineCause | undefined;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  decline: [decline: Decline];
  /** "None" is undefined: the plain decline leaves the field out of the recipe. */
  cause: [cause: DeclineCause | undefined];
}>();

const declineRow = computed<Choice>(() => ({
  label: "Decline",
  square: true,
  value: decline,
  options: choiceOptions(DECLINES),
  pick: (value: string) => emit("decline", value as Decline),
}));

const causeRow = computed<Choice>(() => {
  const options = choiceOptions(["none", ...DECLINE_CAUSES]);
  return {
    label: "Cause",
    square: options.length > 3,
    value: cause ?? "none",
    options,
    pick: (value: string) => emit("cause", value === "none" ? undefined : (value as DeclineCause)),
  };
});
</script>
