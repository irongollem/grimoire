<!-- The session on the rail: the button says whether one is running; `SessionRail` is in the flyout. -->
<template>
  <RailFlyout label="Session" panel-class="w-60 p-2">
    <template #trigger="{ open, toggle }">
      <RailTip :text="label" :disabled="open">
        <AppButton
          variant="subtle"
          size="icon-sm"
          tone="primary"
          class="relative size-9"
          :active="isRunning || anyRunning"
          :icon="anyRunning ? IconEncounter : isRunning ? IconPlay : IconNavSessions"
          icon-size="md"
          aria-haspopup="dialog"
          :aria-expanded="open"
          :aria-label="busy ? `${label}, something is running` : label"
          data-testid="rail-session"
          @click="toggle"
        />
        <span
          v-if="busy"
          class="pointer-events-none -ml-2 size-2 rounded-full bg-primary"
          data-testid="rail-session-busy"
        />
      </RailTip>
    </template>
    <SessionRail />
  </RailFlyout>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import RailFlyout from "@/components/layout/RailFlyout.vue";
import RailTip from "@/components/layout/RailTip.vue";
import SessionRail from "@/components/layout/SessionRail.vue";
import { useRailSignals } from "@/components/layout/useRailSignals";
import { IconEncounter, IconNavSessions, IconPlay } from "@/lib/icons";

const { isRunning, anyRunning, busy } = useRailSignals();

const label = computed(() => (anyRunning.value ? "Combat running" : isRunning.value ? "Session live" : "No session running"));
</script>
