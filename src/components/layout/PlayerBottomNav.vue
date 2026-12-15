<template>
  <!-- ── Bottom navigation bar ──────────────────────────────────────────── -->
  <!-- pb-safe pushes the nav's inner content above the iOS home indicator;
       pl-safe / pr-safe keep the edge buttons off landscape notches. -->
  <nav class="fixed bottom-0 inset-x-0 z-40 bg-card border-t border-border h-[calc(4rem+env(safe-area-inset-bottom))] pb-safe pl-safe pr-safe">
    <div class="flex items-stretch justify-around">

      <!-- A phone pins the first 4; sm and up pins the first 7. -->
      <PlayerNavLink
        v-for="(item, i) in tabletNav"
        :key="item.id"
        :item="item"
        shape="bar"
        :count="count"
        :unread="unreadPaths.includes(item.to)"
        :class="i < MOBILE_NAV_SLOTS ? 'flex' : 'hidden sm:flex'"
      />

      <!-- More button (always) -->
      <button
        type="button"
        class="relative flex flex-col items-center justify-center gap-0.5 flex-1 py-2.5 sm:py-3 transition-colors"
        :class="showMore ? 'text-primary' : 'text-muted-foreground hover:text-foreground'"
        @click="emit('open-more')"
      >
        <IconGridView class="h-5 w-5 shrink-0" />
        <!-- Something new in a section that lives behind More at this width. -->
        <span v-if="moreUnreadMobile" class="sm:hidden absolute top-1.5 left-1/2 ml-1.5 h-2 w-2 rounded-full bg-destructive" aria-label="New" />
        <span v-if="moreUnreadTablet" class="hidden sm:block absolute top-1.5 left-1/2 ml-1.5 h-2 w-2 rounded-full bg-destructive" aria-label="New" />
        <span class="text-label md:text-xs">More</span>
      </button>

    </div>
  </nav>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconGridView } from '@/lib/icons';
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { useHearthWaiting } from "@/composables/player/useHearthWaiting";
import PlayerNavLink from "@/components/layout/PlayerNavLink.vue";
import { MOBILE_NAV_SLOTS, TABLET_NAV_SLOTS } from "@/lib/playerNav";

const { showMore, unreadPaths } = defineProps<{
  showMore: boolean;
  /** Nav paths with something new (usePlayerUnread). */
  unreadPaths: readonly string[];
}>();

const emit = defineEmits<{
  'open-more': [];
}>();

const { sortedNav } = usePlayerNavPrefs();

// No session start: the badge leaves loot out rather than load the chat history on every player page (#999).
const { count } = useHearthWaiting();

const mobileNav = computed(() => sortedNav.value.slice(0, MOBILE_NAV_SLOTS));
const tabletNav = computed(() => sortedNav.value.slice(0, TABLET_NAV_SLOTS));

// The More button carries the dot for whatever is unread but not pinned at this width.
// A saved order can put the Hearth behind More, which then has to carry what its badge would.
const newPaths = computed(() => (count.value > 0 ? [...unreadPaths, "/play"] : unreadPaths));
const moreUnreadMobile = computed(() => newPaths.value.some((p) => !mobileNav.value.some((i) => i.to === p)));
const moreUnreadTablet = computed(() => newPaths.value.some((p) => !tabletNav.value.some((i) => i.to === p)));
</script>
