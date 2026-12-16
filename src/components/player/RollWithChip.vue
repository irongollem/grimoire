<template>
  <div v-if="member" class="inline-flex" data-testid="roll-with-chip">
    <AppButton
      ref="chip"
      variant="chip"
      size="xs"
      :active="nextRollMode !== 'normal'"
      class="max-md:min-h-11"
      aria-haspopup="dialog"
      :aria-expanded="open"
      data-testid="roll-with-chip-button"
      @click="open = !open"
    >
      <!-- The phone bar also holds the page's name: the usual mode is not spelled out there. -->
      <span class="md:hidden">{{ nextRollMode === "normal" ? "Roll" : `Roll: ${SHORT[nextRollMode]}` }}</span>
      <span class="hidden md:inline">Roll with: {{ LONG[nextRollMode] }}</span>
    </AppButton>

    <AnchoredPanel v-if="panelWanted" v-model:open="open" :anchor="trigger" title="Roll with" panel-class="w-96 p-2">
      <RollWithBody :member="member" />
    </AnchoredPanel>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useTemplateRef, watch, watchEffect } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { nextRollMode } from "@/composables/dice/useNextRollMode";
import { useParty } from "@/composables/party/useParty";
import { useAuthStore } from "@/stores/auth";

/**
 * "Roll with": the player's advantage or disadvantage pick, reachable from every player page (#1437 t11). The pick is the
 * one module-level value the Skills and Combat rows of the sheet edit too, so the chip and those rows always agree. The
 * body (`RollWithBody`, loaded on first open) is `PlayerRollModeControl`, so the DM's rulings and "They cancel out" read exactly as on the sheet. Nothing
 * renders without a character: the pick belongs to one.
 */

// Loaded when first opened: the layout carries the chip on every player page, and the body reads the whole character.
const RollWithBody = defineAsyncComponent(() => import("@/components/player/RollWithBody.vue"));
// The panel too (the popover's positioning, the phone's sheet), and only once it is first wanted: on a cold player page they
// were two more files and about 3 kB before anyone touched the chip (#1437 perf budgets).
const AnchoredPanel = defineAsyncComponent(() => import("@/components/common/overlays/AnchoredPanel.vue"));
const LONG: Readonly<Record<string, string>> = { normal: "Normal", advantage: "Advantage", disadvantage: "Disadvantage" };
const SHORT: Readonly<Record<string, string>> = { advantage: "Adv.", disadvantage: "Disadv." };

const auth = useAuthStore();
const { data: party } = useParty();
const member = computed(() => (auth.linkedPartyMemberId ? (party.value ?? []).find((m) => m.id === auth.linkedPartyMemberId) ?? null : null));

const open = ref(false);
const panelWanted = ref(false);
watch(open, (now) => {
  if (now) panelWanted.value = true;
});

const chipButton = useTemplateRef<InstanceType<typeof AppButton>>("chip");
const trigger = ref<Element | null>(null);
// AppButton is a component, so its root element is what the popover anchors to.
watchEffect(() => {
  const root: unknown = chipButton.value?.$el;
  trigger.value = root instanceof Element ? root : null;
});
</script>
