<template>
  <span v-if="canLookUp" class="relative" :class="fill ? 'flex min-w-0' : 'inline-flex shrink-0'">
    <AppButton
      variant="subtle"
      size="sm"
      :icon="IconSearch"
      :aria-label="unread ? 'Look up, an answer from your Familiar is ready' : 'Look up'"
      :data-testid="testid"
      :class="fill ? 'w-full min-w-0 justify-start gap-1.5 px-2' : ''"
      @click="lookup.openPanel()"
    >
      <span :class="[labelAlways ? '' : 'max-md:hidden', fill ? 'truncate' : '']">Look up</span>
      <KeyCap :class="[labelAlways ? '' : 'max-md:hidden', fill ? 'ml-auto' : '']">{{ combo }}</KeyCap>
    </AppButton>
    <!-- Ask folds into search: a Familiar result the DM has not seen rides on this button. -->
    <span
      v-if="unread"
      class="pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary"
      data-testid="ask-unread"
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import { IconSearch } from "@/lib/icons";
import { useAskUiStore } from "@/stores/ui/ask";
import { useLookupUiStore } from "@/stores/ui/lookup";

/**
 * Look up, shown where the DM is (#1437): the same panel the mod+k hotkey opens, with the key printed for this machine.
 * Icon only below md unless `labelAlways`. Players have no Look up, so it is absent for them.
 */
const { labelAlways = false, fill = false, testid = "lookup-button", showAskUnread = false } = defineProps<{
  labelAlways?: boolean;
  /** Take the row's width, the key cap at the far end (the sidebar). */
  fill?: boolean;
  /** Draw the Familiar's "result is ready" dot, the one AskButton carries elsewhere. */
  showAskUnread?: boolean;
  testid?: string;
}>();

const lookup = useLookupUiStore();
const canLookUp = useCanLookUp();
const ask = useAskUiStore();
const unread = computed(() => showAskUnread && ask.hasUnread);
const combo = formatCombo("mod+k", isMacPlatform());
</script>
