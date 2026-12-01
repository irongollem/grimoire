<template>
  <DashboardWidget title="Level up" :count="waiting" to="/party" action-label="Party →" max-height="none">
    <LevelGrantTool compact />
  </DashboardWidget>
</template>

<script setup lang="ts">
import { computed } from "vue";
import DashboardWidget from "../DashboardWidget.vue";
import LevelGrantTool from "@/components/party/LevelGrantTool.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";

/** The DM's level-up tool on the dashboard (#1298); the count is the characters holding a level to spend. */
const { data: party } = useActiveParty();
const waiting = computed(() => (party.value ?? []).filter((member) => member.unspent_levels > 0).length || undefined);
</script>
