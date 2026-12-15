<template>
  <AccordionSection v-model:open="open" :title="summary ? `${title} · ${summary}` : title">
    <!-- Mounted on first opening, then kept: a half-filled field survives folding, and nothing loads unasked. -->
    <div v-if="seen" class="flex flex-col gap-4">
      <slot />
    </div>
  </AccordionSection>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import AccordionSection from "@/components/common/AccordionSection.vue";

const { title, summary = null } = defineProps<{
  title: string;
  /** What is set inside, shown on the closed header ("Loot · 3"); null when nothing is. */
  summary?: string | null;
}>();

const open = ref(false);
const seen = ref(false);
watch(open, (isOpen) => {
  if (isOpen) seen.value = true;
});
</script>
