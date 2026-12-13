<template>
  <header
    class="sidenav:hidden flex items-center gap-3 px-4 py-3 border-b border-border bg-card sticky top-0 z-30"
  >
    <h1 class="text-heading font-semibold text-gold-500 flex-1 truncate">
      {{ pageTitle }}
    </h1>

    <AppButton
      v-if="canLookUp"
      variant="ghost"
      size="inline"
      icon-size="lg"
      :icon="IconSearch"
      aria-label="Look up"
      data-testid="topbar-lookup"
      @click="lookup.openPanel()"
    />

    <!-- Ask Grimoire sits beside Look up at every width (DM only). -->
    <AskButton v-if="canAskHere" size="icon-sm" />

    <!-- The session control. One implementation at both widths now: it used to
         be a segmented pair at md+ and a separate single-word pill on phones,
         which meant two components rendering the same state and drifting. The
         control is already compact at rest ("Start session") and becomes a
         status once running, so the phone case needed nothing of its own. -->
    <div v-if="isDm" :class="['shrink-0 md:w-44', { 'w-32': !isRunning }]">
      <SessionControl />
    </div>

    <!-- Phones reach it from the More sheet: here it would squeeze the page title. -->
    <DmScratchpadToggle size="xs" class="hidden shrink-0 sm:inline-flex" />
  </header>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { IconSearch } from '@/lib/icons';
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useAuthStore } from "@/stores/auth";
import { useLookupUiStore } from "@/stores/ui/lookup";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import AppButton from "@/components/common/controls/AppButton.vue";
import DmScratchpadToggle from "@/components/notes/DmScratchpadToggle.vue";
import AskButton from "@/components/ask/AskButton.vue";
import { useCanAsk } from "@/composables/ask/useCanAsk";
import SessionControl from "./SessionControl.vue";

const route = useRoute();
const auth = useAuthStore();
const lookup = useLookupUiStore();
const canLookUp = useCanLookUp();
const isDm = computed(() => auth.currentRole === "dm");

const pageTitle = computed(() => (route.meta.title as string | undefined) ?? "Grimoire");
const canAskHere = useCanAsk();
// A running session's chip is only as wide as its dot and clock on a phone.
const { isRunning } = useCampaignSession();
</script>
