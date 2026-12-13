<template>
  <SettingsSection title="Navigation" description="Drag to reorder. The first 4 (or 7 on tablet) appear in the quick bar.">
    <ReorderList :items="sortedNav" :badge-count="MOBILE_NAV_SLOTS" badge-label="bar" @reorder="setNavOrder" />
  </SettingsSection>
</template>

<script setup lang="ts">
import ReorderList from "@/components/common/controls/ReorderList.vue";
import SettingsSection from "@/components/common/settings/SettingsSection.vue";
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { MOBILE_NAV_SLOTS } from "@/lib/playerNav";

const { sortedNav, setNavOrder } = usePlayerNavPrefs();
</script>
