<template>
  <div class="relative bg-card border-t border-border rounded-t-2xl px-5 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] shadow-xl">
    <div class="w-10 h-1 rounded-full bg-muted-foreground/30 mx-auto mb-5" />

    <!-- The campaign in play, as the DM's More sheet opens with theirs. -->
    <AppButton variant="menu" size="body" block class="mb-4 rounded-lg border border-border" @click="emit('open-campaigns')">
      <div class="h-9 w-9 rounded-md bg-primary/20 flex items-center justify-center shrink-0">
        <IconNavCampaign class="h-4 w-4 text-primary" />
      </div>
      <div class="flex-1 min-w-0 text-left">
        <p class="text-body font-bold text-foreground leading-tight truncate">{{ campaignName }}</p>
        <p v-if="characterName" class="text-caption text-muted-foreground italic truncate leading-tight">Playing {{ characterName }}</p>
      </div>
      <IconChevronRight class="h-4 w-4 text-muted-foreground shrink-0" />
    </AppButton>

    <!-- A phone's top bar has no room for the Familiar beside the page's name. -->
    <AppButton v-if="canOpenFamiliar" variant="subtle" size="body" block class="mb-4 justify-start gap-2.5 min-h-11 sm:hidden" :icon="IconAsk" data-testid="more-familiar" @click="openFamiliar">
      Familiar
    </AppButton>

    <div class="grid grid-cols-4 sm:grid-cols-7 gap-1">
      <PlayerNavLink
        v-for="item in sortedNav"
        :key="item.id"
        :item="item"
        shape="grid"
        :count="count"
        :unread="unreadPaths.includes(item.to)"
        @click="emit('close')"
      />
    </div>

    <AppButton
      v-if="updateAvailable"
      variant="tinted"
      tone="primary"
      size="md"
      block
      class="mt-4 py-3"
      :icon="IconRefresh"
      label="Reload to update"
      @click="reloadApp"
    />
  </div>
</template>

<script setup lang="ts">
import { IconAsk, IconChevronRight, IconNavCampaign, IconRefresh } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import PlayerNavLink from "@/components/layout/PlayerNavLink.vue";
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { useHearthWaiting } from "@/composables/player/useHearthWaiting";
import { updateAvailable, reloadApp } from "@/composables/useAppUpdate";
import { useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";

const { unreadPaths, campaignName, characterName } = defineProps<{
  /** Nav paths with something new (usePlayerUnread). */
  unreadPaths: readonly string[];
  campaignName: string;
  characterName: string | null;
}>();

const emit = defineEmits<{
  close: [];
  'open-campaigns': [];
}>();

const { sortedNav } = usePlayerNavPrefs();
const { count } = useHearthWaiting();

const ask = useAskUiStore();
const canOpenFamiliar = useCanOpenPlayerFamiliar();
function openFamiliar() {
  emit("close");
  ask.openPanel();
}
</script>
