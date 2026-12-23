<template>
  <!-- A bar's way into the campaign chat: it only opens (or shuts) the one `CampaignChat` the layout mounts. -->
  <AppButton
    variant="ghost"
    :size="labelled ? 'sm' : 'icon-sm'"
    :label="labelled ? 'Chat' : undefined"
    :collapse-label-on-mobile="labelled"
    :tooltip="labelled ? undefined : 'Chat'"
    :aria-label="appUi.chatHasUnread ? 'Chat, unread messages' : 'Chat'"
    class="relative shrink-0"
    data-testid="chat-button"
    @click="appUi.toggleChat()"
  >
    <template #icon>
      <IconMessage class="h-4 w-4" />
      <span
        v-if="appUi.chatHasUnread"
        class="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-destructive"
        data-testid="chat-unread"
      />
    </template>
  </AppButton>
</template>

<script setup lang="ts">
/**
 * Every bar's Chat button (#1459): the app's and the player's top bars, and the own bar of each full screen, where the
 * floating edge tab is not drawn. Extra attributes (`size`, `shape`, `class`) reach the `AppButton`.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconMessage } from "@/lib/icons";
import { useAppUiStore } from "@/stores/ui/app";

/** The word "Chat" beside the icon, hidden on the narrowest screens. */
const { labelled = false } = defineProps<{ labelled?: boolean }>();

const appUi = useAppUiStore();
</script>
