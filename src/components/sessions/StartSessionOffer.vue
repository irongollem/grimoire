<template>
  <!-- The table view can be opened with `?view=session` while nothing runs, and looks the same
       as during an evening. This says so where the DM is looking, and offers the start (#1437). -->
  <div v-if="loaded && !isRunning">
    <CautionNotice class="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span>No session is running: reveals are not announced to your players, and their app does not show the table as live.</span>
      <AppButton
        variant="outline"
        size="sm"
        class="shrink-0"
        label="Start session"
        :disabled="pending"
        @click="confirmOpen = true"
      />
    </CautionNotice>

    <SessionStartDialog v-model:open="confirmOpen" :pending="pending" @confirm="confirmStart" />
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import type { StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import AppButton from "@/components/common/controls/AppButton.vue";
import CautionNotice from "@/components/common/feedback/CautionNotice.vue";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";

// `loaded` keeps the strip from flashing before the open session has been read.
const { loaded, isRunning, pending, startSession } = useSessionActions();
const confirmOpen = ref(false);

async function confirmStart(options: StartSessionOptions) {
  confirmOpen.value = false;
  await startSession(options);
}
</script>
