<template>
  <!-- One presenter for everything that happens to a player while they look (#1299): a presentation first, then a level
       gained, then the quiet cards. A level waits while a presentation is open, and during a fight. -->
  <PresentedMoment @active="presenting = $event" />

  <LevelMoment
    v-if="level && !presenting && !levelHeld"
    :key="level.memberId"
    :moment="level"
    @choose="dismissLevelMoment(level.memberId)"
    @later="dismissLevelMoment(level.memberId)"
  />

  <!-- Cards sit above the phone nav (or the battle map's own bar), and in the right-hand column on a wide screen. The
       wrapper never takes a click itself, so the page under it stays usable, and announces politely without taking focus. -->
  <div
    aria-live="polite"
    role="status"
    data-testid="moments-cards"
    class="pointer-events-none fixed inset-x-3 z-[60] flex flex-col md:inset-x-auto md:right-4 md:w-88"
    :style="{ bottom: lift }"
  >
    <ArrivalCards v-if="showCards" :items="cards" @dismiss="dismissCards(cards.map((c) => c.key))" @open="markOpened" />
  </div>
</template>

<script setup lang="ts">
/**
 * Mounted once by the player layout. The cards and the level moment are async: a player with nothing arriving never
 * downloads them (boot budgets). Nothing renders for a DM playing a character: they revealed those things themselves.
 */
import { computed, defineAsyncComponent, ref } from "vue";
import { useRoute } from "vue-router";
import { useArrivals } from "@/composables/player/useArrivals";
import { useMarkRead } from "@/composables/player/useReadItems";
import { useIsBarNav, useIsMobile } from "@/composables/useBreakpoint";
import type { ArrivalCardItem } from "@/composables/player/useArrivals";

const PresentedMoment = defineAsyncComponent(() => import("@/components/moments/presented/PresentedMoment.vue"));
const ArrivalCards = defineAsyncComponent(() => import("@/components/moments/cards/ArrivalCards.vue"));
const LevelMoment = defineAsyncComponent(() => import("@/components/moments/level/LevelMoment.vue"));

const { levelHeld = false } = defineProps<{
  /** A fight is running: a level waits for it to end. */
  levelHeld?: boolean;
}>();

const route = useRoute();
const isMobile = useIsMobile();
const isBarNav = useIsBarNav();
const { cards, levelMoment: level, dismissCards, dismissLevelMoment } = useArrivals();
const { mutate: markRead } = useMarkRead();

const presenting = ref(false);
// While a presentation or a level is up, the cards wait behind it (they are not lost: they are still queued).
const showCards = computed(() => cards.value.length > 0 && !presenting.value && !(level.value && !levelHeld));

// The bottom of the screen belongs to a bar: the layout's nav, or on a phone's battle map its own Map / My sheet / Roll
// bar (PlayerMapNav, 3.25rem). The card stands above it, with a hand's breadth to spare.
const lift = computed(() => {
  const fullscreenPhone = isMobile.value && route.meta.fullscreenMobile === true;
  if (fullscreenPhone) return route.name === "player-encounter-map" ? "calc(3.25rem + env(safe-area-inset-bottom) + 0.75rem)" : "calc(env(safe-area-inset-bottom) + 0.75rem)";
  if (isBarNav.value) return "calc(4rem + env(safe-area-inset-bottom) + 0.75rem)";
  return "1rem";
});

function markOpened(item: ArrivalCardItem) {
  markRead({ entityType: item.kind, entityId: item.entityId });
}
</script>
