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
      <span class="md:hidden">Roll: {{ SHORT[nextRollMode] }}</span>
      <span class="hidden md:inline">Roll with: {{ LONG[nextRollMode] }}</span>
    </AppButton>

    <Teleport v-if="!isPhone" to="body">
      <div
        v-if="open"
        :ref="(el) => (floatingRef = el as HTMLElement | null)"
        data-slip
        role="dialog"
        aria-label="Roll with"
        class="z-300 w-96 rounded-md border border-border bg-popover p-2 text-foreground shadow-lg"
        :style="floatingStyle"
      >
        <RollWithBody :member="member" />
      </div>
    </Teleport>
    <MobileSheet v-else v-model:open="open" title="Roll with">
      <RollWithBody :member="member" />
    </MobileSheet>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useTemplateRef, watchEffect } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { useBelow } from "@/composables/useBreakpoint";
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
const LONG: Readonly<Record<string, string>> = { normal: "Normal", advantage: "Advantage", disadvantage: "Disadvantage" };
const SHORT: Readonly<Record<string, string>> = { normal: "Normal", advantage: "Adv.", disadvantage: "Disadv." };

const auth = useAuthStore();
const { data: party } = useParty();
const member = computed(() => (auth.linkedPartyMemberId ? (party.value ?? []).find((m) => m.id === auth.linkedPartyMemberId) ?? null : null));

const isPhone = useBelow("md");
const open = ref(false);

const chipButton = useTemplateRef<InstanceType<typeof AppButton>>("chip");
const trigger = ref<Element | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(trigger, open, () => (open.value = false));
// AppButton is a component, so its root element is what the popover anchors to.
watchEffect(() => {
  const root: unknown = chipButton.value?.$el;
  trigger.value = root instanceof Element ? root : null;
});
</script>
