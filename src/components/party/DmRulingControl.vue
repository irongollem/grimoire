<template>
  <!-- A ruling is written to the character's sheet, which a test run leaves alone (#1437). -->
  <div v-if="!testRun.active()" ref="containerRef" class="relative flex w-fit">
    <AppButton
      variant="subtle"
      size="xs"
      label="Ruling"
      :icon-right="IconChevronDown"
      :aria-label="`Ruling for ${member.name}`"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    />
    <AnchoredPanel v-if="panelWanted" v-model:open="open" :anchor="containerRef" :title="title" titled panel-class="w-80">
      <DmRulingBody :member="member" :creature="creature" @close="open = false" />
    </AnchoredPanel>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconChevronDown } from "@/lib/icons";
import { useTestRun } from "@/composables/encounters/useTestRun";
import type { D20Creature } from "@/rules/d20";
import type { PartyMember } from "@/types/party.types";

/**
 * The DM's "Ruling" button on a hero (#1437 t11): grant advantage or disadvantage for the next d20 roll, or until removed. An anchored
 * popover beside a pointer, a bottom sheet on a phone, like the reveal control. Only a DM's screen renders it; the database refuses anyone else.
 */
const { member, creature } = defineProps<{ member: PartyMember; creature?: D20Creature }>();

// Loaded on first open: the button sits on every hero of the dashboard's party widget, and the panel (its positioning and
// sheet) and body (the rulings, their writes, the engine's reading of the character) made it a 14 kB file of its own on a
// cold dashboard (#1437 perf budgets).
const AnchoredPanel = defineAsyncComponent(() => import("@/components/common/overlays/AnchoredPanel.vue"));
const DmRulingBody = defineAsyncComponent(() => import("@/components/party/DmRulingBody.vue"));

const testRun = useTestRun();
const open = ref(false);
const panelWanted = ref(false);
watch(open, (now) => {
  if (now) panelWanted.value = true;
});
const title = computed(() => `Give ${member.name}`);
const containerRef = ref<HTMLElement | null>(null);
</script>
