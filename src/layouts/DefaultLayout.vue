<template>
  <!-- h-dvh (dynamic viewport height) tracks mobile browser chrome as it
       shows/hides, preventing the bottom of the layout from being hidden
       below Safari's URL bar. h-screen would overflow on mobile Safari. -->
  <!-- `pr-(--dock-right)`: the docked DM scratchpad's width while it is open,
       so the page lays out beside it (see base.css). -->
  <!-- `overflow-clip`, never `overflow-hidden`: a hidden box is still a scroll container, and `focus()`, `scrollIntoView`
       and the browser's own "keep the caret in view" all scroll it. The sidebar's links overflow this box, so a hidden
       shell could be slid up by ~700px: the header left the screen and the docked sound deck rose into the middle of
       the page with bare paper under it (the Canon page, 24 Nov 2026). A clipped box cannot be scrolled by anything. -->
  <div class="flex h-dvh overflow-clip bg-background pr-(--dock-right)" data-testid="app-shell" :style="chromeStyle">
    <AppSidebar v-if="showSidebar" />

    <div class="relative flex-1 flex flex-col min-w-0">
      <!-- Account-frozen notice (chargeback/fraud or admin freeze) -->
      <SuspensionBanner />

      <!-- Suppressed on mobile full-screen takeover routes (NPC detail/edit),
           which render their own top app bar — avoids two stacked top bars. -->
      <AppTopBar v-if="!fullscreenMobile && !editorFocus" />

      <!-- Bottom padding reserves room for the docked DM bottom nav so
           page/list bottoms aren't hidden behind it; reset whenever the
           sidebar (not the bottom bar) is the nav chrome, and dropped
           entirely on full-screen takeover routes (which own their full
           viewport). The bar/sidebar boundary is pointer-driven, not just
           width-driven — see the `barnav:`/`sidenav:` custom variants in
           src/assets/main.css. -->
      <main
        ref="mainEl"
        class="flex flex-1 min-h-0 flex-col overflow-y-auto sidenav:pb-0"
        :class="fullscreenMobile || editorFocus ? '' : 'pb-[calc(var(--bar-nav-room)+var(--dock-bottom,0px))]'"
      >
        <div v-if="returnTo" class="border-b border-border bg-card px-3 py-2">
          <AppButton :to="returnTo" label="Back to quest beat" size="sm" variant="subtle" />
        </div>
        <AnnouncementBanner audience="dm" />
        <DmCampaignGate>
          <slot />
        </DmCampaignGate>
      </main>

      <!-- The sound deck: in the column's flow on a desktop, so it pushes the
           page up rather than covering it; a sheet above the bar on a phone.
           Its height is --dock-bottom (see base.css). -->
      <SoundDeck v-if="isDm" />
    </div>

    <!-- Docked, mode-aware DM bottom navigation — shown whenever the bar (not
         the sidebar) is the nav chrome: touch-first devices and narrow
         windows alike, see the `barnav:`/`sidenav:` custom variants in
         src/assets/main.css. Hidden on full-screen takeover routes so it
         doesn't collide with the screen's own bottom action bar. -->
    <DmBottomNav v-if="!fullscreenMobile && !editorFocus" />

    <!-- The right-hand dock Look up, the Familiar and the chat share; it comes first so its body exists before they teleport into it. -->
    <SideDock />

    <!-- Look up: the dock's third tab, or a sheet on a phone. -->
    <LookupPanel v-if="lookupWanted" />

    <!-- The edge tab is the desktop's way in. With a bar, or on a full screen, a `ChatButton` is (#1459); a phone's
         full-screen page is a bar device too. -->
    <CampaignChat :hide-tab="isBarNav || editorFocus" />

    <!-- Quick create (#1437): mounted the first time a DM asks for it, then kept, so a save outlives the sheet. -->
    <QuickCreateSheet v-if="isDm && quickCreateWanted" />

    <!-- Ask Grimoire: mounted the first time it is opened, then kept, so a run started in it outlives the panel,
         and its notice, even when the DM loses the Familiar meanwhile (the panel is then closed, not unmounted). -->
    <AskPanel v-if="ask.everOpened" />

    <!-- Asked once per load, and only of a DM: a session left running for days
         is still broadcasting reveals at players who are not at the table. -->

    <!-- Add Sound hosts music generation; mounted the first time it opens, then kept, so a dismissed generation outlives it. -->
    <AddSoundDialog v-if="mountedAddSoundDialog" />

    <!-- Shows a pill for every active/completed/errored AI generation -->
    <AiGenerationBadge />

    <!-- DM scratchpad: docked note panel that follows the entity on screen -->
    <DmScratchpad v-if="isDm" />

    <!-- App-wide shortcuts: the sound palette and the shortcut cheat sheet -->
    <GlobalHotkeys />

    <!-- Another NPC's sheet on top of the one being read, from a name in its family or connections -->
    <NpcPeekHost />

    <!-- Shown when the account has more active campaigns than its limit allows,
         e.g. after a downgrade, or when a young player's inherited limits lapse -->
    <DowngradeCampaignPickerModal
      v-if="campaignQuota"
      :show="showDowngradePicker"
      :campaign-limit="campaignQuota.limit"
      :child-account="auth.isChildAccount"
    />

    <!-- The owner's AI choices on campaign open: the chooser for a campaign that never chose, and
         the one-time Pro re-ask -->
    <AiUseNoticeGate />

    <!-- EU AI Act Art 50(1) AI-use notice — asked by useAiUseGate before a DM's first AI action -->
    <AiUseFirstActionGate />

    <!-- EU AI Act Art 50(1) likeness consent gate — opened by useLikenessGate
         before any portrait-bearing generation (Simulacrum, chronicle scene
         references, group portrait, NPC disguise) -->
    <LikenessNoticeGate />

    <!-- Blocking re-consent gate for an account whose terms_version predates
         the current one (#919) — also the only path by which a pre-existing
         account discovers it needs to become parent-managed. -->
    <TermsGate />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onScopeDispose, ref, useTemplateRef, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute } from "vue-router";
import { useIsBarNav, useIsMobile } from "@/composables/useBreakpoint";
import { useDmSidebarFold } from "@/composables/layout/useSidebarFold";
import AppSidebar from "@/components/layout/AppSidebar.vue";
import AppTopBar from "@/components/layout/AppTopBar.vue";
import DmBottomNav from "@/components/layout/DmBottomNav.vue";
import DmCampaignGate from "@/components/campaign/DmCampaignGate.vue";
import SideDock from "@/components/layout/SideDock.vue";
import CampaignChat from "@/components/chat/CampaignChat.vue";
import { useLookupUiStore } from "@/stores/ui/lookup";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { useSideDockOpen } from "@/composables/layout/useSideDockOpen";
import { useAskUiStore } from "@/stores/ui/ask";
import { useHotkeys } from "@/composables/useHotkeys";
import AiGenerationBadge from "@/components/common/ai/AiGenerationBadge.vue";
import SoundDeck from "@/components/soundboard/deck/SoundDeck.vue";
import DmScratchpad from "@/components/notes/DmScratchpad.vue";
import GlobalHotkeys from "@/components/layout/GlobalHotkeys.vue";
import NpcPeekHost from "@/components/npcs/NpcPeekHost.vue";
import DowngradeCampaignPickerModal from "@/components/billing/DowngradeCampaignPickerModal.vue";
import SuspensionBanner from "@/components/billing/SuspensionBanner.vue";
import AiUseNoticeGate from "@/components/campaign/AiUseNoticeGate.vue";
import AiUseFirstActionGate from "@/components/campaign/AiUseFirstActionGate.vue";
import AnnouncementBanner from "@/components/announcements/AnnouncementBanner.vue";
import LikenessNoticeGate from "@/components/campaign/LikenessNoticeGate.vue";
import TermsGate from "@/components/account/TermsGate.vue";
import { useAudioThemeTriggers } from "@/composables/soundboard/useAudioThemeTriggers";
import { usePartyAmbience } from "@/composables/campaign/usePartyAmbience";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useCampaignLiveSync } from "@/composables/campaign/useCampaignLiveSync";
import { isOverQuota, useQuota } from "@/composables/billing/useQuota";
import { initPlaceholderFocalPoints } from "@/lib/placeholderFocalPoints";
import { afterFirstPaint } from "@/lib/afterFirstPaint";
import { activeThemeId } from "@/lib/themeRuntime";
import { darkChromeStyle } from "@/lib/memorials/hallGround";
import { safeQuestReturnTo } from "@/lib/quests/navigation";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useBackgroundIndexing } from "@/composables/ai/useBackgroundIndexing";
import { provideSecretDisclosures } from "@/composables/npcs/useCampaignSecrets";
import { useCanOpenFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";
import { useLazyMount } from "@/composables/useLazyMount";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

// Look up brings the fight store and its rules with it, so it loads when first asked for.
const LookupPanel = defineAsyncComponent(() => import("@/components/lookup/LookupPanel.vue"));

// Async, and it must stay async: the dialog's closure (the sound forms, the generation composables) would
// otherwise ride in the entry chunk, which no cold page load can use. It mounts on its first open and then
// stays (a latch, never a mirror), so its credit and provider reads stay off the boot.
const AddSoundDialog = defineAsyncComponent(
  () => import("@/components/soundboard/AddSoundDialog.vue"),
);
const { addSoundDialogOpen } = storeToRefs(useSoundboardUiStore());
const mountedAddSoundDialog = useLazyMount(addSoundDialogOpen);

// Quick create carries five create mutations, so it too loads when first asked for.
const QuickCreateSheet = defineAsyncComponent(
  () => import("@/quickCreate/public/components/QuickCreateSheet.vue"),
);
const quickCreate = useQuickCreate();
const quickCreateWanted = useLazyMount(computed(() => quickCreate.request.value !== null));

// Background work starts after first paint and an idle moment (#999): the
// admin-configured placeholder focal points (only a fallback for FocalImage's
// smartcrop). It is not on screen, so it should not queue ahead of the
// requests that draw the page.
const cancelBackground = afterFirstPaint(() => {
  void initPlaceholderFocalPoints();
});
onScopeDispose(cancelBackground);

// Full-screen mobile takeover routes (e.g. NPC detail/edit) render their own
// top + bottom bars, so the global AppTopBar / DmBottomNav are suppressed and
// the <main> bottom padding dropped. Only below md — desktop is never affected.
// This is deliberately phone-width-only regardless of pointer type: tablets
// get desktop-style detail views plus the bar, never the full-screen takeover.
const route = useRoute();
const auth = useAuthStore();
const isDm = computed(() => auth.currentRole === "dm");
const canOpenFamiliar = useCanOpenFamiliar();

// Ask Grimoire (#1253). The panel is loaded the first time it is opened; the key that opens it is always there.
const ask = useAskUiStore();
const AskPanel = defineAsyncComponent(() => import("@/components/ask/AskPanel.vue"));
// Losing the Familiar (another role, no campaign) shuts the panel; it stays mounted for a run in flight.
watch(canOpenFamiliar, (allowed) => {
  if (!allowed) ask.closePanel();
});
useHotkeys(
  [
    {
      combo: "mod+j",
      description: "Ask your Familiar",
      // Like mod+k, it pulls focus from wherever it is, including another field.
      allowInTextEntry: true,
      handler: () => ask.openPanel(),
    },
  ],
  { layer: "global", enabled: canOpenFamiliar },
);
// Look up (#1437), from anywhere, a text field included: the shortcut's job is to pull focus to its box.
const lookup = useLookupUiStore();
// What was being read belongs to the side it was found on: nothing of it crosses to or from the player portal.
function forgetLookup() {
  lookup.clearSubject();
  lookup.closePanel();
}
forgetLookup();
onBeforeUnmount(forgetLookup);
const dockOpen = useSideDockOpen();
// Kept once mounted, so what was typed survives the dock being shut.
const lookupWanted = ref(false);
watch(
  () => dockOpen.value || lookup.open,
  (wanted) => {
    if (wanted) lookupWanted.value = true;
  },
  { immediate: true },
);
const canLookUp = useCanLookUp();
useHotkeys(
  [{ combo: "mod+k", description: "Look up anything", allowInTextEntry: true, handler: () => lookup.openPanel() }],
  { layer: "global", enabled: canLookUp },
);
// Fills the campaign's search index behind the DM's back, once per session.
useBackgroundIndexing(isDm);
// Labels a [secret] block an NPC memory disclosed, in every viewer on screen (#1053).
provideSecretDisclosures(() => isDm.value);
const isMobile = useIsMobile();
// An editor that owns the screen (the Cartographer while building) sets this; the
// sidebar and both bars give way to its own slim bar so the map gets the room.
// One the DM still navigates from (the runner, the Scriptorium) also sets
// `focusSidebar`, which keeps the sidebar; the bars stay away (#1437).
const { editorFocus, focusSidebar } = storeToRefs(useAppUiStore());
const showSidebar = computed(() => !editorFocus.value || focusSidebar.value === "rail");
const isBarNav = useIsBarNav();
const { toggle: toggleSidebar } = useDmSidebarFold();
useHotkeys(
  [
    {
      combo: "mod+\\",
      description: "Collapse navigation",
      // The Scriptorium opens with the rail and the caret in the page; the combo types nothing.
      allowInTextEntry: true,
      handler: toggleSidebar,
    },
  ],
  { layer: "global", enabled: () => showSidebar.value && !isBarNav.value },
);
const fullscreenMobile = computed(() => isMobile.value && !!route.meta.fullscreenMobile);
// A page that is always dark (meta.darkChrome, the Hall of the Fallen) takes the bars with it:
// the theme's dark twin is set on the shell, so the top bar and bottom nav match the page, and
// the shell's ground is the wall's stone, so a rubber-band scroll past the page shows wall.
const chromeStyle = computed(() => (route.meta.darkChrome ? darkChromeStyle(activeThemeId.value) : undefined));

// A new page starts at its top. The router's `scrollBehavior` scrolls
// `window`, but this shell is pinned to `h-dvh` and `<main>` is what scrolls
// below lg, so a page used to open at whatever depth the previous one was left
// at: the Atlas landing halfway down a place on a phone (4 Oct 2026).
// Keyed on the top-level route record rather than the path, so a child route
// that keeps its list mounted underneath (an NPC sheet over `/npcs`, see
// `useDetailModal`) does not throw the list's place away. Lists that restore
// their own depth (`useScrollRestore`) do it on mount, after this.
const mainEl = useTemplateRef<HTMLElement>("mainEl");
watch(
  () => route.matched[0],
  (record, previous) => {
    if (record !== previous && mainEl.value) mainEl.value.scrollTop = 0;
  },
);
const returnTo = computed(() => typeof route.query.returnTo === "string"
  ? safeQuestReturnTo(route.query.returnTo, "")
  : "");

useCampaignPresence();
useCampaignLiveSync();

// Listens for encounters and locations asking for a theme. Mounted here rather
// than on the soundboard page because the DM is looking at the encounter when
// it fires, not at the board.
useAudioThemeTriggers();

// Keeps ambience following the party's actual position for the length of a
// session (#790), rather than whatever the DM has open in the Atlas. App-level
// like the listener above: the party's position is campaign-wide state, not a
// per-route concern.
usePartyAmbience();

// The database's own count and limit (`check_quota`), so the picker follows
// whatever limits the account really has, including a young player's inherited
// ones. It already leaves out archived campaigns and the demo campaign (#912),
// which occupies no slot, so loading it never sends anyone to the picker.
const { quota: campaignQuota } = useQuota("campaigns");

const showDowngradePicker = computed(() => isOverQuota(campaignQuota.value));
</script>
