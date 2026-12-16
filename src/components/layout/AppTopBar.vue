<template>
  <header
    class="sidenav:hidden flex items-center gap-3 px-4 py-3 border-b border-border bg-card sticky top-0 z-30"
  >
    <h1 class="text-heading font-semibold text-gold-500 flex-1 truncate">
      {{ pageTitle }}
    </h1>

    <LookUpButton testid="topbar-lookup" show-ask-unread />

    <!-- Chat lives in the bar where the bar is the nav (phones, touch tablets); the edge tab stays elsewhere.
         Icon-only below sm so the title, search and the session chip all fit at 390px. -->
    <AppButton
      variant="ghost"
      size="sm"
      label="Chat"
      collapse-label-on-mobile
      class="relative shrink-0"
      data-testid="topbar-chat"
      @click="appUi.toggleChat()"
    >
      <template #icon>
        <IconMessage class="h-4 w-4" />
        <span
          v-if="appUi.chatHasUnread"
          data-testid="topbar-chat-unread"
          class="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-destructive"
        />
      </template>
    </AppButton>

    <!-- The session control. One implementation at both widths now: it used to
         be a segmented pair at md+ and a separate single-word pill on phones,
         which meant two components rendering the same state and drifting. The
         control is already compact at rest ("Start session") and becomes a
         status once running, so the phone case needed nothing of its own. -->
    <!-- A running session's chip is only as wide as its dot and clock on a phone. CSS, not the session state: this
         bar is the players' too, and reading it here would fetch for them. -->
    <div v-if="isDm" class="w-32 shrink-0 max-md:has-data-live:w-auto md:w-44">
      <SessionControl />
    </div>

    <!-- Phones reach it from the More sheet: here it would squeeze the page title. -->
    <DmScratchpadToggle size="xs" class="hidden shrink-0 sm:inline-flex" />
  </header>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import LookUpButton from "@/components/lookup/LookUpButton.vue";
import DmScratchpadToggle from "@/components/notes/DmScratchpadToggle.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconMessage } from "@/lib/icons";
import { useAppUiStore } from "@/stores/ui/app";
import { topBarTitle } from "@/composables/layout/useTopBarTitle";
import SessionControl from "./SessionControl.vue";

const route = useRoute();
const auth = useAuthStore();
const isDm = computed(() => auth.currentRole === "dm");

const appUi = useAppUiStore();

const pageTitle = computed(
  () => topBarTitle.value ?? (route.meta.title as string | undefined) ?? "Grimoire",
);
</script>
