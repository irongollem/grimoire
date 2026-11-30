<template>
  <AppInput :model-value="draft" tone="card" size="body" :placeholder="placeholder" @update:model-value="onInput(String($event))" />
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { namesFromText } from "./passiveKinds";

/**
 * A list of names typed as "fire, cold". The text is kept here while the DM types, so a trailing comma is not eaten by
 * the list it parses to; it is replaced only when the list changes from outside.
 */
const { names, placeholder } = defineProps<{ names: readonly string[]; placeholder?: string }>();
const emit = defineEmits<{ "update:names": [value: string[]] }>();

const draft = ref(names.join(", "));
watch(
  () => names,
  (next) => {
    if (next.join("|") !== namesFromText(draft.value).join("|")) draft.value = next.join(", ");
  },
);

function onInput(text: string) {
  draft.value = text;
  emit("update:names", namesFromText(text));
}
</script>
