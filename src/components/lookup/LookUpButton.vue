<template>
  <AppButton
    v-if="canLookUp"
    variant="subtle"
    size="sm"
    :icon="IconSearch"
    aria-label="Look up"
    :data-testid="testid"
    @click="lookup.openPanel()"
  >
    <span :class="labelAlways ? '' : 'max-md:hidden'">Look up</span>
    <KeyCap :class="labelAlways ? '' : 'max-md:hidden'">{{ combo }}</KeyCap>
  </AppButton>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import { IconSearch } from "@/lib/icons";
import { useLookupUiStore } from "@/stores/ui/lookup";

/**
 * Look up, shown where the DM is (#1437): the same panel the mod+k hotkey opens, with the key printed for this machine.
 * Icon only below md unless `labelAlways`. Players have no Look up, so it is absent for them.
 */
const { labelAlways = false, testid = "lookup-button" } = defineProps<{
  labelAlways?: boolean;
  testid?: string;
}>();

const lookup = useLookupUiStore();
const canLookUp = useCanLookUp();
const combo = formatCombo("mod+k", isMacPlatform());
</script>
