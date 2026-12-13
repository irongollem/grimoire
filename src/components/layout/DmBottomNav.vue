<template>
  <!-- Docked, mode-aware bottom navigation. Serves touch-first devices and
       narrow windows (barnav) — pointer type, not width, decides. See the
       barnav/sidenav custom variants in src/assets/main.css. Only DMs see
       it; players have their own portal nav. -->
  <nav
    v-if="isDm"
    ref="bar"
    class="fixed inset-x-0 bottom-0 z-40 flex justify-center border-t border-border bg-card px-1.5 sidenav:hidden md:px-4"
    :style="barStyle"
  >
    <div class="grid w-full grid-cols-5 items-end md:flex md:w-auto">
      <template v-for="slot in barSlots" :key="slot.key">
        <!-- Center action: Prep = create FAB, Play = dice roller -->
        <div v-if="slot.kind === 'fab'" class="flex justify-center md:w-22 md:shrink-0">
          <!-- Prep: a gold "+" create FAB, raised above the bar -->
          <button
            v-if="appUi.dmMode === 'prep'"
            type="button"
            class="-mt-7 flex h-14 w-14 items-center justify-center rounded-full border-[0.1875rem] border-card bg-primary text-primary-foreground shadow-lg transition-transform active:scale-95"
            aria-label="Create"
            @click="onCreate"
          >
            <IconAdd class="h-6 w-6" />
          </button>

          <!-- Play: reuse the existing DiceRoller, raised into the FAB position.
               It owns its own trigger + foldout panel, so we just elevate it. -->
          <div v-else class="-mt-7">
            <DiceRoller class="dm-nav-dice" />
          </div>
        </div>

        <!-- More — also doubles as the "you are somewhere only the sheet can
             reach" indicator, so it stays lit whenever no shown tab is active. -->
        <button
          v-else-if="slot.kind === 'more'"
          type="button"
          class="flex flex-col items-center gap-0.5 py-1.5 transition-colors md:w-22 md:shrink-0"
          :class="moreActive ? 'text-primary' : 'text-muted-foreground'"
          data-test="bar-more"
          @click="moreOpen = true"
        >
          <span class="relative flex h-6 w-6 items-center justify-center">
            <span
              v-if="moreActive"
              class="absolute -inset-x-3 -inset-y-0.75 rounded-full bg-primary/15"
            />
            <IconMore class="relative h-[1.45rem] w-[1.45rem]" />
          </span>
          <span class="text-label leading-none">More</span>
        </button>

        <!-- Primary tab -->
        <button
          v-else
          type="button"
          class="flex flex-col items-center gap-0.5 py-1.5 transition-colors md:w-22 md:shrink-0"
          :class="
            isActive(slot.tab.to) ? 'text-primary' : 'text-muted-foreground'
          "
          v-prefetch="slot.tab.to"
          @click="go(slot.tab.to)"
        >
          <span class="relative flex h-6 w-6 items-center justify-center">
            <span
              v-if="isActive(slot.tab.to)"
              class="absolute -inset-x-3 -inset-y-0.75 rounded-full bg-primary/15"
            />
            <component
              :is="slot.tab.icon"
              class="relative h-[1.45rem] w-[1.45rem]"
            />
          </span>
          <span class="text-label leading-none">{{
            slot.tab.shortLabel ?? slot.tab.label
          }}</span>
        </button>
      </template>
    </div>
  </nav>

  <!-- More sheet — every section, grouped, with the Prep/Play toggle + a
       context-aware "New …" action (the only create path in Play mode). -->
  <DmNavMoreSheet
    v-if="isDm"
    v-model:open="moreOpen"
    :bar-routes="barRoutes"
    :create="barCreateAction"
    @edit-bar="editBar"
  />
  <DmBarEditor v-if="isDm && editorMounted" v-model:open="editorOpen" />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, useTemplateRef, watch, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  IconMore,
  IconAdd,
} from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { type NavItem } from "@/lib/nav";
import { useDmBarPrefs } from "@/composables/nav/useDmBarPrefs";
import { useLazyMount } from "@/composables/useLazyMount";
import { barCreateAction, barNavMounted } from "@/composables/useBarCreate";
import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";
import DiceRoller from "@/components/common/dice/DiceRoller.vue";
import DmNavMoreSheet from "./DmNavMoreSheet.vue";

const vPrefetch = usePrefetchOnIntent();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const appUi = useAppUiStore();

const isDm = computed(() => auth.currentRole === "dm");

const moreOpen = ref(false);
const editorOpen = ref(false);
// Deferred: most visits never edit the bar, and this component is in the boot.
const DmBarEditor = defineAsyncComponent(() => import("./DmBarEditor.vue"));
const editorMounted = useLazyMount(editorOpen);
// A link inside the sheet (the live rail, the session sheet's recap) leads away from it.
watch(
  () => route.path,
  () => {
    moreOpen.value = false;
    editorOpen.value = false;
  },
);

// One sheet at a time: More closes before the editor opens.
function editBar() {
  moreOpen.value = false;
  editorOpen.value = true;
}

// The bar's height depends on its font and the safe area, so it is measured
// and published as `--bar-nav-height` on <html> for the layers that sit on it
// (the folded sound deck). A guessed 4.5rem left a gap above a ~4rem bar.
const bar = useTemplateRef<HTMLElement>("bar");
let barObserver: ResizeObserver | null = null;
function clearBarHeight(): void {
  barObserver?.disconnect();
  barObserver = null;
  document.documentElement.style.removeProperty("--bar-nav-height");
}
watchEffect(() => {
  clearBarHeight();
  const node = bar.value;
  if (node === null) return;
  const publish = (): void =>
    document.documentElement.style.setProperty("--bar-nav-height", `${node.getBoundingClientRect().height}px`);
  publish();
  if (typeof ResizeObserver === "undefined") return;
  barObserver = new ResizeObserver(publish);
  barObserver.observe(node);
});
onBeforeUnmount(clearBarHeight);

// Tells each page's "New …" button that this bar's "+" now runs it.
watchEffect(() => {
  barNavMounted.value = bar.value !== null;
});
onBeforeUnmount(() => {
  barNavMounted.value = false;
});

// The DM's saved order over the default pools (SESSION_TAB_ROUTES), cut to what
// this width holds: 3 on a phone, then 6, 8 and 10 at md, lg and xl.
const { barSize, barItems } = useDmBarPrefs();
const visibleTabs = computed(() => barItems(appUi.dmMode === "play" ? "play" : "prep").slice(0, barSize.value));

// The More-sheet gold dot marks only tabs actually visible on the bar.
const barRoutes = computed(() => visibleTabs.value.map((t) => t.to));

// The visible tabs split evenly around the center action: the first half
// sits left of the FAB, the rest sits right of it, then More closes the bar.
// At V=3 (phone) this reproduces the original fixed layout exactly: 2 tabs +
// center + 1 tab + More.
type Slot =
  | { kind: "tab"; key: string; tab: NavItem }
  | { kind: "fab"; key: "fab" }
  | { kind: "more"; key: "more" };

const barSlots = computed<Slot[]>(() => {
  const t = visibleTabs.value;
  const firstHalfCount = Math.ceil(t.length / 2);
  const slots: Slot[] = t
    .slice(0, firstHalfCount)
    .map((tab, i) => ({ kind: "tab", key: tab.to + "-" + i, tab }));
  slots.push({ kind: "fab", key: "fab" });
  t.slice(firstHalfCount).forEach((tab, i) => {
    slots.push({ kind: "tab", key: tab.to + "-" + (firstHalfCount + i), tab });
  });
  slots.push({ kind: "more", key: "more" });
  return slots;
});

// env() safe-area can't live in a Tailwind class, so the bar padding is a style.
const barStyle = {
  paddingTop: "0.375rem",
  paddingBottom: "calc(0.375rem + env(safe-area-inset-bottom))",
} as const;

function isActive(to: string): boolean {
  return route.path === to || route.path.startsWith(to + "/");
}

// Whether any tab actually shown in the bar is active. When false, the
// current route only lives in the More sheet, so More itself must read
// active — otherwise sheet-only sections (e.g. /soundboard) light up nothing.
const shownTabActive = computed(() =>
  barSlots.value.some((s) => s.kind === "tab" && isActive(s.tab.to)),
);
const moreActive = computed(() => moreOpen.value || !shownTabActive.value);

function go(to: string) {
  if (!isActive(to)) router.push(to);
}

// The center "+" creates in the section on screen, through the page's own
// handler (`useBarCreate`). A section with nothing to create opens the More
// grid instead.
function onCreate() {
  const action = barCreateAction.value;
  if (action) action.run();
  else moreOpen.value = true;
}
</script>

<style scoped>
@reference "@/assets/main.css";

/* Restyle the reused DiceRoller trigger into the raised gold center FAB so it
   reads as the bar's primary action without duplicating the roller's logic. */
.dm-nav-dice :deep(.dice-trigger) {
  @apply h-14 w-14 rounded-full border-[0.1875rem] border-card bg-primary text-primary-foreground shadow-lg;
}
.dm-nav-dice :deep(.dice-trigger.is-open) {
  @apply bg-primary text-primary-foreground border-card;
}
.dm-nav-dice :deep(.dice-trigger svg) {
  @apply h-6 w-6;
}
/* The roller's foldout defaults to an absolute, right-anchored w-72 panel.
   Anchored to the centered FAB that runs off-screen on a phone, so dock it as a
   full-width foldout above the bar instead (matching the More sheet's feel).
   This block applies whenever the bar is showing (barnav — touch devices and
   narrow windows), not just on phones; the media query below narrows it back
   down for tablet-width barnav viewports. */
.dm-nav-dice :deep(.dice-panel) {
  position: fixed;
  left: 0.75rem;
  right: 0.75rem;
  bottom: calc(4.5rem + env(safe-area-inset-bottom));
  top: auto;
  width: auto;
  margin: 0;
  max-height: calc(100dvh - 9rem);
  overflow-y: auto;
}

/* A full-bleed foldout is right on a phone but wrong on a 1366px tablet —
   center a fixed-width panel above the FAB instead. */
@media (width >= 48rem) {
  .dm-nav-dice :deep(.dice-panel) {
    left: 50%;
    right: auto;
    width: 24rem;
    transform: translateX(-50%);
  }
}
</style>
