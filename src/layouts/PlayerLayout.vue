<template>
  <!-- `overflow-clip`, never `overflow-hidden`: see DefaultLayout. A hidden shell is still scrollable by a focus or a jump. -->
  <div class="h-dvh bg-background flex overflow-clip" data-testid="app-shell" :style="chromeStyle">
    <!-- The player's nav, by screen (#1437 y5): a sidebar, a touch rail, or the bottom bar below. None before a campaign. -->
    <PlayerNavRail
      v-if="nav === 'rail'"
      :show-more="showMore"
      :unread-paths="unreadPaths"
      :campaign-name="campaignName"
      @open-more="showMore = true"
      @open-search="openSearch"
    />
    <PlayerSidebar
      v-else-if="nav === 'sidebar'"
      :unread-paths="unreadPaths"
      :campaign-name="campaignName"
      :character-name="characterName"
      @open-search="openSearch"
    />

    <div class="flex min-w-0 flex-1 flex-col">
      <PlayerTopBar
        v-if="!fullscreenMobile"
        :campaign-name="campaignName"
        :character-name="characterName"
        :any-running="anyRunning"
        :needs-roll="needsRoll"
        :nav="nav"
        @toggle-menu="showMenu = !showMenu"
        @open-search="openSearch"
      />

      <!-- At the AI table (#1021): the account is a DM's, the seat is a player's. Not on the sitting itself, which
           has its own bar; on every other player page it is the way back to the story and to the DM's side. -->
      <div
        v-if="tableUi.tablePlay && route.name !== 'table-session'"
        class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-2"
        data-testid="table-play-banner"
      >
        <span class="text-label-lg font-semibold text-foreground">Playing {{ tablePlayName }}</span>
        <span class="flex-1" />
        <AppButton :to="`/play/table/${tableUi.tablePlay.sessionId ?? 'new'}`" variant="outline" size="md" label="Back to the story" />
        <AppButton variant="ghost" size="md" label="The Dungeon Master's side" @click="exitTablePlay" />
      </div>

      <PlayerEncounterToast v-model:show="encounterLiveToast" :needs-roll="needsRoll" />

      <!-- Content + sidebars — reserve space above the fixed bottom nav,
           extending into the home-indicator safe area so the nav and gesture bar
           don't both land on top of the last row of content on notched phones. -->
      <div
        class="relative flex-1 min-h-0 flex overflow-hidden"
        :class="barShown ? 'pb-[calc(4rem+env(safe-area-inset-bottom))]' : ''"
        :data-bar-space="barShown || undefined"
      >
        <!-- Encounter sidebar (md+, left) -->
        <Transition name="encounter-panel">
          <aside
            v-if="playerUi.encounterPanelOpen && !isMobile"
            class="flex flex-col shrink-0 bg-card h-full min-h-0"
            :style="{ width: encounterPanelWidth + 'px', containerType: 'inline-size' }"
          >
            <PlayerEncounterPanel @close="playerUi.encounterPanelOpen = false" />
          </aside>
        </Transition>

        <!-- Drag handle — visible whenever the encounter panel is open -->
        <div
          v-if="playerUi.encounterPanelOpen && !isMobile"
          class="encounter-resize-handle"
          title="Drag to resize"
          @mousedown.prevent="startEncounterResize($event)"
          @touchstart.prevent="startEncounterResizeTouch($event)"
        />

        <main ref="mainEl" class="flex-1 overflow-y-auto">
          <!-- Same as App.vue: the outgoing page stays mounted, only hidden,
               while a slow route chunk downloads, so a cancelled navigation
               finds its scroll and form state intact. Outside the padded
               wrapper because RouteSkeleton brings its own page padding. -->
          <AnnouncementBanner audience="player" />
          <RouteSkeleton v-if="navigationPending" />
          <div
            v-show="!navigationPending"
            :class="fullscreenMobile || route.meta.fillsMain ? 'h-full' : 'px-4 py-6'"
          >
            <!-- Renders nothing unless the DM is actually sharing audio, so a
                 table that plays in one room never sees it. -->
            <PlayerAudioStream class="mb-4" />
            <RouterView />
          </div>
        </main>
        <SideDock contained :lookup-docked="nav === 'sidebar'" />
        <PlayerLookupPanel v-if="lookupWanted && nav !== null" :docked="nav === 'sidebar'" />
        <!-- The player's Familiar: rolls only, never a model. Mounted when first opened, then kept. -->
        <PlayerFamiliarPanel v-if="familiarMounted" />
        <CampaignChat :hide-tab="true" />
      </div>

      <PlayerBottomNav v-if="barShown" :show-more="showMore" :unread-paths="unreadPaths" @open-more="showMore = true" />
    </div>
  </div>

  <BugReportModal v-if="bugReportMounted" v-model="bugReportOpen" />

  <!-- Location quick-view opened from @location chips in rich text -->
  <PlayerLocationDialog v-if="locationDialogMounted" />

  <!-- EU AI Act Art 50(1) likeness consent gate — opened by useLikenessGate
       before any portrait-bearing generation (Simulacrum, chronicle scene
       references, group portrait, NPC disguise) -->
  <LikenessNoticeGate />

  <!-- EU AI Act Art 50(1) AI-use notice — asked by useAiUseGate before a DM's first AI action; here
       for a DM playing a character at the AI table -->
  <AiUseFirstActionGate />

  <!-- Blocking re-consent gate for an account whose terms_version predates
       the current one (#919) — also the only path by which a pre-existing
       account discovers it needs to become parent-managed. -->
  <TermsGate />

  <!-- What happens to a player while they look (#1299): what the DM presents, a level gained, a reveal's quiet card.
       Silent while a DM plays a character. A level waits for a running fight to end. -->
  <MomentsHost :level-held="anyRunning" :bar-shown="barShown" />

  <!-- The death notice (#982): once per person, never over a live encounter. -->
  <MemorialTolling :suppressed="anyRunning" />

  <!-- Without a nav there is no More sheet or sidebar to offer a new build, so the menu does. -->
  <PlayerAccountMenu v-model:open="showMenu" :no-campaign="nav === null" @report-bug="bugReportOpen = true" />

  <PlayerCampaignsSheet v-if="campaignSheetMounted" v-model:open="appUi.playerCampaignsOpen" />

  <!-- "More" panel -->
  <Teleport to="body">
    <Transition name="more-panel">
      <div
        v-if="showMore"
        class="fixed inset-0 z-50 flex flex-col justify-end"
      >
        <div class="absolute inset-0 bg-black/50" @click="showMore = false" />

        <PlayerNavGrid
          :unread-paths="unreadPaths"
          :campaign-name="campaignName"
          :character-name="characterName"
          @close="showMore = false"
          @open-campaigns="showMore = false; appUi.playerCampaignsOpen = true"
        />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import MemorialTolling from "@/components/memorials/MemorialTolling.vue";
import MomentsHost from "@/components/moments/MomentsHost.vue";
import AnnouncementBanner from "@/components/announcements/AnnouncementBanner.vue";
import { ref, computed, watch, defineAsyncComponent, toRef, useTemplateRef, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useIsMobile } from "@/composables/useBreakpoint";
import AppButton from "@/components/common/controls/AppButton.vue";
import RouteSkeleton from "@/components/common/feedback/RouteSkeleton.vue";
import { navigationPending } from "@/router/navigationPending";
import { useNeedsInitiativeRoll } from "@/composables/encounters/useNeedsInitiativeRoll";
import { usePlayerEncounterLive } from "@/composables/encounters/useEncounterLive";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { useTableUiStore } from "@/aiTable/public/table";
import { usePlayerUiStore } from "@/stores/ui/player";
import { useCampaignStore } from "@/stores/campaign";
import { useCampaignById } from "@/composables/campaign/useCampaigns";
import { useParty } from "@/composables/party/useParty";
import { useCampaignLiveSync } from "@/composables/campaign/useCampaignLiveSync";
import { usePlayerRemovalGuard } from "@/composables/player/usePlayerRemovalGuard";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import PlayerTopBar from "@/components/layout/PlayerTopBar.vue";
import PlayerAccountMenu from "@/components/layout/PlayerAccountMenu.vue";
import PlayerEncounterToast from "@/components/layout/PlayerEncounterToast.vue";
import SideDock from "@/components/layout/SideDock.vue";
import CampaignChat from "@/components/chat/CampaignChat.vue";
import PlayerBottomNav from "@/components/layout/PlayerBottomNav.vue";
import PlayerNavGrid from "@/components/layout/PlayerNavGrid.vue";
import PlayerNavRail from "@/components/layout/PlayerNavRail.vue";
import PlayerSidebar from "@/components/layout/PlayerSidebar.vue";
import { useSidebarFold } from "@/composables/layout/useSidebarFold";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { useHotkeys } from "@/composables/useHotkeys";
import { usePlayerFamiliarEntry } from "@/composables/ask/usePlayerFamiliarEntry";
import { usePlayerNavMode } from "@/composables/player/usePlayerNavMode";
import { useLookupUiStore } from "@/stores/ui/lookup";
import { usePlayerUnread } from "@/composables/player/usePlayerUnread";
import { useLazyMount } from "@/composables/useLazyMount";
import LikenessNoticeGate from "@/components/campaign/LikenessNoticeGate.vue";
import AiUseFirstActionGate from "@/components/campaign/AiUseFirstActionGate.vue";
import TermsGate from "@/components/account/TermsGate.vue";
import PlayerAudioStream from "@/components/soundboard/PlayerAudioStream.vue";
import { activeThemeId } from "@/lib/themeRuntime";
import { darkChromeStyle } from "@/lib/memorials/hallGround";

const auth = useAuthStore();
const appUi = useAppUiStore();
const tableUi = useTableUiStore();
const playerUi = usePlayerUiStore();
const campaign = useCampaignStore();
// Deferred — a dialog most sessions never open should not be entry-chunk
// weight. Latched rather than mirrored so a half-typed report survives a
// close/reopen, exactly as the always-mounted version did.
const BugReportModal = defineAsyncComponent(
  () => import("@/components/common/overlays/BugReportModal.vue"),
);

// #999: both mount only on first open. Each owns a query (the shared-locations
// RPC, the player's campaign list) that cost a request on every cold load of the
// portal for a panel most sessions never show.
const PlayerLocationDialog = defineAsyncComponent(
  () => import("@/components/player/PlayerLocationDialog.vue"),
);
const PlayerCampaignsSheet = defineAsyncComponent(
  () => import("@/components/layout/PlayerCampaignsSheet.vue"),
);

// #1138: renders only in the desktop encounter sidebar; its lightboxes and
// family block stay off the cold /play load until a fight is shown.
const PlayerEncounterPanel = defineAsyncComponent(
  () => import("@/components/player/PlayerEncounterPanel.vue"),
);

// A player's Search loads when first asked for: its reads are no part of opening the portal.
const PlayerLookupPanel = defineAsyncComponent(
  () => import("@/components/lookup/PlayerLookupPanel.vue"),
);

const PlayerFamiliarPanel = defineAsyncComponent(
  () => import("@/components/player/PlayerFamiliarPanel.vue"),
);

const bugReportOpen = ref(false);
const bugReportMounted = useLazyMount(bugReportOpen);
const route = useRoute();
// A page that is always dark (meta.darkChrome, the Hall of the Fallen) takes the bars with it,
// on a stone ground so a rubber-band scroll past the page shows wall, not vellum's paper.
const chromeStyle = computed(() => (route.meta.darkChrome ? darkChromeStyle(activeThemeId.value) : undefined));

const membershipCampaignId = computed(() => auth.membership?.campaign_id ?? null);
watch(membershipCampaignId, (id) => {
  if (id && !campaign.activeCampaignId) campaign.activeCampaignId = id;
}, { immediate: true });

const { data: campaignData } = useCampaignById(() => campaign.activeCampaignId);
watch(campaignData, (c) => {
  if (c && (!campaign.activeCampaign || campaign.activeCampaign.theme !== c.theme)) {
    campaign.switchToCampaign(c);
  }
}, { immediate: true });

const router = useRouter();
const { data: partyMembers } = useParty();

useCampaignPresence();
useCampaignLiveSync();
usePlayerRemovalGuard();

const isMobile = useIsMobile();
// Same rule as DefaultLayout: below md only, a route that is a full-screen
// takeover drops the layout's own top bar, bottom nav and content padding.
const fullscreenMobile = computed(() => isMobile.value && !!route.meta.fullscreenMobile);
// Keep the player encounter subscription alive for the entire session so state
// stays in sync even when the player navigates away from the encounter page.
const { liveState: playerLiveState, liveStateLoaded: runningLoaded } =
  usePlayerEncounterLive(() => campaign.activeCampaignId);

const anyRunning = computed(() => playerLiveState.value?.is_running === true);
const needsRoll = useNeedsInitiativeRoll(
  () => playerLiveState.value?.combatants_live,
  () => auth.linkedPartyMemberId,
);
const encounterLiveToast = ref(false);
const encounterPanelWidth = ref(288); // w-72 default

function startEncounterResize(e: MouseEvent) {
  const startX = e.clientX;
  const startWidth = encounterPanelWidth.value;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  function onMove(ev: MouseEvent) {
    encounterPanelWidth.value = Math.max(180, Math.min(520, startWidth + (ev.clientX - startX)));
  }
  function onUp() {
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onUp);
  }
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
}

function startEncounterResizeTouch(e: TouchEvent) {
  const startX = e.touches[0].clientX;
  const startWidth = encounterPanelWidth.value;
  document.body.style.userSelect = "none";
  function onMove(ev: TouchEvent) {
    encounterPanelWidth.value = Math.max(180, Math.min(520, startWidth + (ev.touches[0].clientX - startX)));
  }
  function onEnd() {
    document.body.style.userSelect = "";
    document.removeEventListener("touchmove", onMove);
    document.removeEventListener("touchend", onEnd);
  }
  document.addEventListener("touchmove", onMove, { passive: false });
  document.addEventListener("touchend", onEnd);
}

// Auto-open the encounter panel when a fight reaches the players.
// On the initial page load (oldVals undefined/falsy) just open the panel silently.
// Mid-session transitions also show the toast so the player is notified.
watch([runningLoaded, anyRunning], ([loaded, isRunning], oldVals) => {
  if (!loaded) return;
  // When the fight ends the panel goes with it: left open it showed "No encounter in progress" in a column the sheet
  // needs, with no Live button to shut it from (#1437).
  if (!isRunning) {
    if (oldVals?.[1]) playerUi.encounterPanelOpen = false;
    return;
  }
  playerUi.encounterPanelOpen = true;
  if (oldVals?.[0]) {
    encounterLiveToast.value = true;
    setTimeout(() => { encounterLiveToast.value = false; }, 6000);
  }
}, { immediate: true });
// The flag lives in the player store (other player surfaces read it), but it belongs to this visit: leaving the
// portal shuts the panel. Before unmount, so it cannot shut the panel a newly mounted layout just opened.
onBeforeUnmount(() => {
  playerUi.encounterPanelOpen = false;
});

const campaignName = computed(() => campaign.activeCampaign?.name ?? "Campaign");

const characterName = computed(() => {
  if (!auth.linkedPartyMemberId || !partyMembers.value) return null;
  return partyMembers.value.find((m) => m.id === auth.linkedPartyMemberId)?.name ?? null;
});

const showMore = ref(false);

const screenNav = usePlayerNavMode();
// The test `usePlayerNavPrefs` makes: with no campaign there is nothing to switch between, so no nav at all.
const nav = computed(() => (auth.isPlayer || tableUi.playingAs ? screenNav.value : null));
const barShown = computed(() => nav.value === "bar" && !fullscreenMobile.value);
// The sidebar has no More button, so a sheet opened before the screen changed would have nothing to belong to.
watch(nav, (now) => {
  if (now !== "bar" && now !== "rail") showMore.value = false;
});

const lookup = useLookupUiStore();
const dockOpen = useSideDockOpen();
function openSearch() {
  showMore.value = false;
  lookup.openPanel();
}
// Kept once mounted, so what was typed survives a close. With a sidebar the search box sits above every dock tab.
const lookupWanted = ref(false);
watch(
  () => lookup.open || (nav.value === "sidebar" && dockOpen.value),
  (wanted) => {
    if (wanted) lookupWanted.value = true;
  },
  { immediate: true },
);
// No Search with no campaign: everything it finds is on a page the guard sends such a player home from.
useHotkeys([{ combo: "mod+k", description: "Search", allowInTextEntry: true, handler: openSearch }], {
  layer: "global",
  enabled: () => nav.value !== null,
});
const { toggle: toggleSidebar } = useSidebarFold();
useHotkeys([{ combo: "mod+\\", description: "Collapse navigation", handler: toggleSidebar }], {
  layer: "global",
  enabled: () => nav.value === "sidebar",
});

const { mounted: familiarMounted } = usePlayerFamiliarEntry();

const showMenu = ref(false);
const campaignSheetMounted = useLazyMount(toRef(appUi, "playerCampaignsOpen"));
const locationDialogOpen = computed(() => playerUi.playerLocationDialogId !== null);
const locationDialogMounted = useLazyMount(locationDialogOpen);
const { unreadPaths } = usePlayerUnread();
// The campaigns sheet's flag lives in a store, so it must be shut here or it outlives the page it was opened on.
watch(() => route.path, () => {
  showMore.value = false;
  appUi.playerCampaignsOpen = false;
});

// A new page starts at its top, as in DefaultLayout: `<main>` is what scrolls
// here, not `window`, so the router's `scrollBehavior` never reached it and a
// player opening their sheet from the Adventurer's Rest landed partway down it.
const mainEl = useTemplateRef<HTMLElement>("mainEl");
watch(
  () => route.matched[0],
  (record, previous) => {
    if (record !== previous && mainEl.value) mainEl.value.scrollTop = 0;
  },
);

// Stepping out of the seat without getting up: the sitting stays open and is picked up again from the Table entry.
const tablePlayName = computed(() => partyMembers.value?.find((m) => m.id === tableUi.tablePlay?.memberId)?.name ?? "your character");
function exitTablePlay() {
  tableUi.exitTablePlay();
  router.push({ name: "dashboard" });
}
</script>

<style scoped>
@reference "@/assets/main.css";

.more-panel-enter-active {
  transition: opacity 0.2s ease;
}
.more-panel-leave-active {
  transition: opacity 0.2s ease;
}
.more-panel-enter-from,
.more-panel-leave-to {
  opacity: 0;
}
.more-panel-enter-active .relative,
.more-panel-leave-active .relative {
  transition: transform 0.25s ease;
}
.more-panel-enter-from .relative,
.more-panel-leave-to .relative {
  transform: translateY(100%);
}

.encounter-panel-enter-active,
.encounter-panel-leave-active {
  transition: width 0.25s ease, opacity 0.2s ease;
  overflow: hidden;
}
.encounter-panel-enter-from,
.encounter-panel-leave-to {
  width: 0 !important;
  opacity: 0;
}

.encounter-resize-handle {
  width: 0.375rem;
  flex-shrink: 0;
  cursor: col-resize;
  background: theme(colors.border / 100%);
  transition: background 0.15s;
  position: relative;
  z-index: 1;
}
/* Expand touch/click surface to ~44px without affecting layout */
.encounter-resize-handle::before {
  content: '';
  position: absolute;
  inset: 0;
  margin-inline: -1.1875rem;
}
.encounter-resize-handle::after {
  content: '';
  position: absolute;
  top: calc(50% - 1.25rem);
  left: 0.0625rem;
  width: 0.25rem;
  height: 2.5rem;
  border-left: 1.5px dotted theme(colors.muted-foreground / 50%);
  border-right: 1.5px dotted theme(colors.muted-foreground / 50%);
}
.encounter-resize-handle:hover {
  background: theme(colors.primary / 30%);
}
.encounter-resize-handle:hover::after {
  border-color: theme(colors.primary / 70%);
}
</style>
