<template>
  <div ref="containerRef" class="relative flex w-fit">
    <AppButton
      variant="subtle"
      size="sm"
      label="Ruling"
      :icon-right="IconChevronDown"
      :aria-label="`Ruling for ${member.name}`"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    />
    <Teleport to="body">
      <div
        v-if="open && !isMobile"
        ref="floatingRef"
        data-slip
        class="z-300 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-border bg-popover shadow-lg"
        :style="floatingStyle"
        role="dialog"
        :aria-label="title"
      >
        <p class="px-3 pt-3 text-heading-xs font-semibold text-foreground">{{ title }}</p>
        <DmRulingBody :member="member" :creature="creature" @close="open = false" />
      </div>
    </Teleport>
    <MobileSheet v-if="isMobile" v-model:open="open" :title="title">
      <DmRulingBody :member="member" :creature="creature" @close="open = false" />
    </MobileSheet>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import DmRulingBody from "@/components/party/DmRulingBody.vue";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { useBelow } from "@/composables/useBreakpoint";
import { IconChevronDown } from "@/lib/icons";
import type { D20Creature } from "@/rules/d20";
import type { PartyMember } from "@/types/party.types";

/**
 * The DM's "Ruling" button on a hero (#1437 t11): grant advantage or disadvantage for the next d20 roll, or until removed. An anchored
 * popover beside a pointer, a bottom sheet on a phone, like the reveal control. Only a DM's screen renders it; the database refuses anyone else.
 */
const { member, creature } = defineProps<{ member: PartyMember; creature?: D20Creature }>();

const open = ref(false);
const isMobile = useBelow("md");
const title = computed(() => `Give ${member.name}`);
const containerRef = ref<HTMLElement | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(containerRef, open, () => { open.value = false; });
</script>
