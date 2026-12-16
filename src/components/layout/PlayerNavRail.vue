<!--
  The player portal's touch rail: a landscape tablet's nav (#1437 y5). The campaign mark and Search stay where they are;
  the tabs between them scroll on a short screen.
-->
<template>
  <nav
    aria-label="Main"
    class="sticky top-0 z-40 flex h-dvh w-[calc(5.25rem+env(safe-area-inset-left))] shrink-0 flex-col border-r border-border bg-card pt-safe pb-safe pl-safe"
  >
    <div class="flex shrink-0 justify-center border-b border-border py-2">
      <PlayerCampaignMark :campaign-name="campaignName" />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <PlayerNavLink
        v-for="item in pinned"
        :key="item.id"
        :item="item"
        shape="rail"
        :count="count"
        :unread="unreadPaths.includes(item.to)"
      />
      <AppButton
        variant="ghost"
        size="inline"
        block
        fill="muted"
        :active="showMore"
        class="relative h-15.5 flex-col gap-0.5 text-label"
        data-testid="rail-more"
        @click="emit('open-more')"
      >
        <IconGridView class="h-6 w-6 shrink-0" />
        <EntityNewDot :is-new="moreUnread" size="sm" class="absolute top-2 left-1/2 ml-2.5" />
        <span>More</span>
      </AppButton>
    </div>

    <div class="shrink-0 border-t border-border">
      <AppButton
        v-if="canOpenFamiliar"
        variant="ghost"
        size="inline"
        block
        fill="muted"
        class="h-15.5 flex-col gap-0.5 text-label"
        data-testid="rail-familiar"
        :active="ask.open"
        :aria-pressed="ask.open"
        @click="ask.togglePanel()"
      >
        <IconAsk class="h-6 w-6 shrink-0" />
        <span>Familiar</span>
      </AppButton>
      <AppButton
        variant="ghost"
        size="inline"
        block
        fill="muted"
        class="h-15.5 flex-col gap-0.5 text-label"
        data-testid="rail-search"
        @click="emit('open-search')"
      >
        <IconSearch class="h-6 w-6 shrink-0" />
        <span>Search</span>
      </AppButton>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import PlayerCampaignMark from "@/components/layout/PlayerCampaignMark.vue";
import PlayerNavLink from "@/components/layout/PlayerNavLink.vue";
import { useHearthWaiting } from "@/composables/player/useHearthWaiting";
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { IconAsk, IconGridView, IconSearch } from "@/lib/icons";
import { TABLET_NAV_SLOTS, unreadBehindMore } from "@/lib/playerNav";

const { showMore, unreadPaths, campaignName } = defineProps<{
  showMore: boolean;
  /** Nav paths with something new (usePlayerUnread). */
  unreadPaths: readonly string[];
  campaignName: string;
}>();

const emit = defineEmits<{
  "open-more": [];
  "open-search": [];
}>();

const { sortedNav } = usePlayerNavPrefs();
const ask = useAskUiStore();
const canOpenFamiliar = useCanOpenPlayerFamiliar();
const { count } = useHearthWaiting();

const pinned = computed(() => sortedNav.value.slice(0, TABLET_NAV_SLOTS));

const moreUnread = computed(() => unreadBehindMore(unreadPaths, count.value, pinned.value));
</script>
