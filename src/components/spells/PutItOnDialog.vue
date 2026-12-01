<template>
  <AppModal :open="open" size="sm" @close="emit('close')">
    <ModalHeader :title="`Put ${spellName} on…`" :icon="IconGenerate" tone="arcane" />
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-2">
      <p class="text-caption text-muted-foreground">Who has it on them? It lasts as the spell does, and the numbers on their sheet follow it.</p>
      <AppCheckbox v-for="c in candidates" :key="c.id" v-model="chosen" :value="c.id" :label="c.name" label-role="body" />
    </div>
    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5">
      <AppButton variant="subtle" size="sm" label="Not now" @click="emit('close')" />
      <AppButton variant="primary" size="sm" label="Put it on" :disabled="chosen.length === 0 || busy" :loading="busy" @click="emit('confirm', chosen)" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { IconGenerate } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";

/**
 * "Put it on" (#911 wave 10): asked after a cast of a spell that does something to its target while it lasts and is not of range Self.
 * The characters of the table are listed with the caster first; one or more may be chosen, as the spell's text allows. The choice starts
 * empty each time it opens, so a second cast never ticks the last cast's targets.
 */
const { open, spellName, candidates, busy } = defineProps<{
  open: boolean;
  spellName: string;
  candidates: readonly { id: string; name: string }[];
  busy: boolean;
}>();
const emit = defineEmits<{ confirm: [ids: string[]]; close: [] }>();

const chosen = ref<string[]>([]);
watch(
  () => open,
  () => {
    chosen.value = [];
  },
);
</script>
