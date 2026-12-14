<template>
  <SettingsSection title="Navigation" description="Drag to reorder. The first 4 (or 7 on tablet) appear in the quick bar.">
    <ReorderList :items="sortedNav" :badge-count="MOBILE_NAV_SLOTS" badge-label="bar" @reorder="setNavOrder" />
    <!-- Only with an order of their own saved: without one the list already is the default. -->
    <AppButton
      v-if="navOrder.length"
      variant="subtle"
      size="md"
      label="Reset to default"
      class="mt-3 pointer-coarse:min-h-11"
      @click="setNavOrder([])"
    />
  </SettingsSection>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import ReorderList from "@/components/common/controls/ReorderList.vue";
import SettingsSection from "@/components/common/settings/SettingsSection.vue";
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { MOBILE_NAV_SLOTS } from "@/lib/playerNav";

const { navOrder, sortedNav, setNavOrder } = usePlayerNavPrefs();
</script>
