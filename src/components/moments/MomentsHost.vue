<template>
  <!-- One presenter for everything that happens to a player while they look (#1299): a presentation first, then a level
       gained, then the quiet cards. A level waits while a presentation is open, and during a fight. -->
  <PresentedMoment v-if="presenterWanted" @active="presenting = $event" />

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
    <ArrivalStack v-if="showCards" :rows="queue" @dismiss="dismissCards" />
  </div>
</template>

<script setup lang="ts">
/**
 * Mounted once by the player layout. The presenter, the cards and the level moment load only when there is something to
 * show: a player with nothing arriving never downloads them (boot budgets). Nothing renders for a DM playing a character: they revealed those things themselves.
 */
import { computed, defineAsyncComponent, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useArrivals } from "@/composables/player/useArrivals";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useCampaignStore } from "@/stores/campaign";

const PresentedMoment = defineAsyncComponent(() => import("@/components/moments/presented/PresentedMoment.vue"));
const ArrivalStack = defineAsyncComponent(() => import("@/components/moments/cards/ArrivalStack.vue"));
const LevelMoment = defineAsyncComponent(() => import("@/components/moments/level/LevelMoment.vue"));

const { levelHeld = false, barShown = false } = defineProps<{
  /** A fight is running: a level waits for it to end. */
  levelHeld?: boolean;
  /** The layout's bottom bar is up: the cards stand above it. */
  barShown?: boolean;
}>();

const route = useRoute();
const isMobile = useIsMobile();
const { queue, levelMoment: level, dismissCards, dismissLevelMoment } = useArrivals();

const presenting = ref(false);
// Once something was presented the presenter stays: it holds what was shown after the DM has moved on.
const campaign = useCampaignStore();
const presenterWanted = ref(false);
watch(() => campaign.isPresenting, (now) => { if (now) presenterWanted.value = true; }, { immediate: true });
// While a presentation or a level is up, the cards wait behind it (they are not lost: they are still queued).
const showCards = computed(() => queue.value.length > 0 && !presenting.value && !(level.value && !levelHeld));

// The bottom of the screen belongs to a bar: the layout's nav, or on a phone's battle map its own Map / My sheet / Roll
// bar (PlayerMapNav, 3.25rem). The card stands above it, with a hand's breadth to spare.
const lift = computed(() => {
  const fullscreenPhone = isMobile.value && route.meta.fullscreenMobile === true;
  if (fullscreenPhone) return route.name === "player-encounter-map" ? "calc(3.25rem + env(safe-area-inset-bottom) + 0.75rem)" : "calc(env(safe-area-inset-bottom) + 0.75rem)";
  if (barShown) return "calc(4rem + env(safe-area-inset-bottom) + 0.75rem)";
  return "1rem";
});
</script>
