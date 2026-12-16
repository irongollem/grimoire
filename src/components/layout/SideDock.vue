<template>
  <!-- The one right-hand column: Look up, the Familiar and the campaign chat are tabs of it, never more columns. -->
  <Transition v-bind="railTransition()">
    <aside
      v-if="open && isDesktop"
      v-show="showsTab"
      class="flex w-104 shrink-0"
      :class="asideClass"
      aria-label="Look up, Familiar and Chat"
      data-testid="side-dock"
      data-side-dock
      :data-mode="overlay ? 'overlay' : 'push'"
    >
      <!-- Fixed width, so the dock slides out from the page edge rather than rewrapping while it opens. -->
      <div class="flex w-104 shrink-0 flex-col border-l border-border bg-card">
        <div class="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
          <div class="flex min-w-0 flex-1 items-center gap-1" role="tablist" aria-label="Right-hand dock">
            <AppButton
              v-if="hasLookupTab"
              role="tab"
              variant="ghost"
              size="sm"
              :label="contained ? 'Search' : 'Look up'"
              :active="lookup.open"
              :aria-selected="lookup.open"
              aria-controls="side-dock-body"
              data-testid="side-dock-tab-lookup"
              @click="lookup.openPanel()"
            />
            <AppButton
              v-if="canOpenFamiliar"
              role="tab"
              variant="ghost"
              size="sm"
              label="Familiar"
              :active="ask.open"
              :aria-selected="ask.open"
              aria-controls="side-dock-body"
              data-testid="side-dock-tab-familiar"
              @click="ask.openPanel()"
            />
            <AppButton
              role="tab"
              variant="ghost"
              size="sm"
              :active="appUi.chatOpen"
              :aria-selected="appUi.chatOpen"
              aria-controls="side-dock-body"
              data-testid="side-dock-tab-chat"
              @click="appUi.openChat()"
            >
              Chat
              <span v-if="appUi.chatHasUnread" class="h-2 w-2 rounded-full bg-destructive" data-testid="side-dock-unread" aria-label="Unread messages" />
            </AppButton>
          </div>
          <AppButton variant="ghost" size="icon-sm" :icon="IconClose" icon-size="md" aria-label="Close" data-testid="side-dock-close" @click="close" />
        </div>
        <!-- LookupPanel's search-or-ask box, above all three tabs. -->
        <div id="side-dock-box" />
        <div id="side-dock-body" class="flex min-h-0 flex-1 flex-col" />
      </div>
    </aside>
  </Transition>
</template>

<script setup lang="ts">
/**
 * One dock for Look up (#1437), the Familiar and the campaign chat (maintainer, 24 Nov 2026; canvas "Ask Grimoire"
 * frames 12 and 13). It owns the column and the tab strip; each body stays where it was (LookupPanel, AskPanel,
 * CampaignChat) and teleports into `#side-dock-body`, which exists once the layout has mounted this before them.
 * Only one is open at a time.
 *
 * Wide windows (110rem: sidebar, about 1100px of page and the dock) lay it in the flow, pushing the page as both
 * columns did; narrower ones slide it over the page with no scrim, so the page keeps its width and a click on it does
 * not close the dock. A phone keeps each one's own bottom sheet, which is why nothing renders here below `md`; the
 * one-at-a-time rule still holds there.
 */
import { computed, onScopeDispose, watch } from "vue";
import { useMediaQuery } from "@vueuse/core";
import { useAbove } from "@/composables/useBreakpoint";
import { useCanOpenFamiliar, useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { railTransition } from "@/lib/motion";
import { IconClose } from "@/lib/icons";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { useLookupUiStore } from "@/stores/ui/lookup";
import AppButton from "@/components/common/controls/AppButton.vue";

/**
 * `contained`: the player layout lays the dock inside its own content row, under its top bar; like the DM's it pushes the
 * page only where there is room (110rem) and slides over it elsewhere, since a player with a sidebar and the fight panel
 * open had a third of the screen left for the sheet (#1437). `lookupDocked`: there,
 * Search is a tab of the dock (a player with a sidebar); without it Search is a sheet of its own.
 */
const { contained = false, lookupDocked = false } = defineProps<{ contained?: boolean; lookupDocked?: boolean }>();

const appUi = useAppUiStore();
const ask = useAskUiStore();
const lookup = useLookupUiStore();
// The player layout's dock follows the player rule: its tab opens the player's Familiar, the only panel there.
const canOpenDmFamiliar = useCanOpenFamiliar();
const canOpenPlayerFamiliar = useCanOpenPlayerFamiliar();
const canOpenFamiliar = computed(() => (contained ? canOpenPlayerFamiliar.value : canOpenDmFamiliar.value));
const canLookUp = useCanLookUp();
const isDesktop = useAbove("md");
const roomToPush = useMediaQuery("(min-width: 110rem)");

const open = useSideDockOpen();
const hasLookupTab = computed(() => canLookUp.value && (!contained || lookupDocked));
// With only a sheet's Search open the column is hidden, not removed: the chat and the Familiar teleport into it.
const showsTab = computed(() => appUi.chatOpen || ask.open || (lookup.open && hasLookupTab.value));
const overlay = computed(() => !roomToPush.value);
const asideClass = computed(() => {
  const shadow = "shadow-[-12px_0_24px_rgb(43_32_25/0.18)]";
  if (overlay.value) return contained ? `absolute right-0 top-0 z-40 h-full min-h-0 ${shadow}` : `fixed right-0 top-0 z-40 h-dvh ${shadow}`;
  return contained ? "h-full min-h-0" : "sticky top-0 h-dvh";
});

// One at a time, whoever opens: every caller that opens one of the three keeps working.
watch(
  () => appUi.chatOpen,
  (isOpen) => {
    if (!isOpen) return;
    ask.closePanel();
    lookup.closePanel();
  },
);
watch(
  () => ask.open,
  (isOpen) => {
    if (!isOpen) return;
    appUi.chatOpen = false;
    lookup.closePanel();
  },
);
watch(
  () => lookup.open,
  (isOpen) => {
    if (!isOpen) return;
    appUi.chatOpen = false;
    ask.closePanel();
  },
);

/**
 * While the dock is on screen it publishes its width as `--dock-right` on <html>, and `AppModal` keeps clear of it
 * (its backdrop and panel stop at the dock's edge). A button inside an open sheet that opens the Familiar (connections'
 * Suggest, Paint portrait) otherwise put the card behind the modal's backdrop, dimmed and unclickable; with room left
 * for it the dock needs no z-index fight, no way past the focus trap and no outside-click exception, for every modal.
 */
const DOCK_WIDTH = "26rem";
watch(
  () => showsTab.value && isDesktop.value && !contained,
  (docked) => {
    const root = document.documentElement;
    if (docked) root.style.setProperty("--dock-right", DOCK_WIDTH);
    else root.style.removeProperty("--dock-right");
  },
  { immediate: true },
);
onScopeDispose(() => document.documentElement.style.removeProperty("--dock-right"));

function close() {
  appUi.chatOpen = false;
  ask.closePanel();
  lookup.closePanel();
}
</script>
