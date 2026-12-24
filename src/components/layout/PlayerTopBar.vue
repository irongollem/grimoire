<template>
  <!-- A finger gets 44px both ways from every control here. On a phone that leaves a running fight's extra pill no
       room beside the page's name (or, on Home, the wordmark), so that takes a line of its own under the controls. -->
  <header
    class="relative min-h-14 border-b border-border bg-card flex items-center px-3 gap-2 md:px-4 md:gap-3 shrink-0 pointer-coarse:[&_a]:min-h-11 pointer-coarse:[&_a]:min-w-11 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11 max-sm:gap-0.5 max-sm:px-2"
    :class="anyRunning ? 'max-sm:flex-wrap max-sm:py-1' : ''"
  >
    <!-- The page's name lives here and nowhere else: a player page draws no
         heading of its own, so its content starts under this bar instead of
         under a title block a third of a screen tall (the maintainer, 14 Nov
         2026: "I already know where I am"). On a phone it leads the bar, as
         the DM top bar does; from md up it sits in the bar's centre, between
         the wordmark and the table's state. Beside an unfolded sidebar the bar
         has no wordmark and its left is empty, so the title stays in the flow
         there, where it cannot run over the date (#1465). A sub-page (`meta.back`) carries its
         way back beside its name rather than as a button in the page. -->
    <div
      v-if="pageTitle"
      class="min-w-0 flex-1 items-center gap-1"
      :class="[
        wordmarkShown ? 'md:absolute md:left-1/2 md:max-w-[34%] md:-translate-x-1/2 md:flex-none' : '',
        onHome ? 'hidden md:flex' : 'flex',
        titleOnOwnLine ? 'max-sm:order-last max-sm:basis-full' : '',
      ]"
    >
      <AppButton
        v-if="backTo"
        :to="backTo"
        variant="ghost"
        size="icon-xs"
        :icon="IconChevronLeft"
        icon-size="md"
        tooltip="Back"
        class="-ml-1 shrink-0"
      />
      <h1 class="min-w-0 line-clamp-2 leading-tight text-heading font-semibold text-gold-500">
        {{ pageTitle }}
      </h1>
    </div>
    <!-- The wordmark: Adventurer's Rest keeps it on a phone (it is the front
         door, not a page in a campaign); every page keeps it from md up. -->
    <!-- A sidebar carries both the wordmark and the campaigns button itself. Folded, it has no room for the wordmark,
         so the bar takes that back. -->
    <div v-if="wordmarkShown" class="flex min-w-0 items-center gap-2 sm:shrink-0" :class="[pageTitle && !onHome ? 'hidden md:flex' : '', anyRunning ? 'max-sm:order-last max-sm:basis-full' : '']">
      <!-- Gives way on a narrow phone, so the triggers at the far end stay on screen. -->
      <BrandLogo class="h-7 w-auto min-w-0 object-contain object-left sm:shrink-0" />
      <!-- The campaign's name opens the campaigns sheet, as the DM sidebar's switcher does (#1437 y8). -->
      <AppButton
        v-if="nav !== null && nav !== 'sidebar'"
        variant="ghost"
        size="inline-caption"
        class="hidden min-w-0 max-w-48 italic lg:inline-flex pointer-coarse:min-h-11"
        aria-haspopup="dialog"
        :ariaLabel="`Campaigns, ${campaignName}`"
        data-testid="header-campaigns"
        @click="appUi.playerCampaignsOpen = true"
      >
        <span class="truncate">· {{ campaignName }}</span>
        <IconChevronUp class="h-3 w-3 shrink-0" />
      </AppButton>
    </div>

    <!-- On a phone the title is what pushes the controls to the far end; on its own line it no longer does. -->
    <div v-if="wordmarkShown || !pageTitle" class="flex-1" :class="pageTitle && !onHome && !anyRunning ? 'hidden md:block' : ''" />

    <!-- In-game today date. From lg: at md the centred title needs the room. Beside the wordmark and a centred title it
         waits a little: from 66rem, since at 1024 it runs into the title while the session chip is up, and from xl while
         a fight is running. -->
    <span v-if="todayLabel" class="hidden items-center gap-1 text-body text-muted-foreground italic shrink-0" :class="dateFrom">
      <IconCalendarDays class="h-3 w-3 text-primary shrink-0" />
      {{ todayLabel }}
    </span>

    <span v-if="characterName && route.name !== 'play' && route.name !== 'play-character'" class="text-caption text-foreground hidden sm:inline">
      {{ characterName }}
    </span>

    <!--
      The table is sitting. Deliberately quiet and not a control: a player can
      do nothing with this except know it, and it answers the question a
      single chat message cannot for someone who joined late or reopened the
      app — "is the DM running the game right now, or prepping?"

      Yields to the live-encounter pill: combat is the more urgent thing, and
      two green lights in one corner is the mistake the DM side already made.
    -->
    <span
      v-if="sessionLive && !anyRunning"
      class="hidden items-center gap-1.5 text-caption text-primary sm:inline-flex shrink-0"
      :title="sessionSince"
    >
      <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" :class="{ 'animate-pulse': !reducedMotion }" />
      {{ sessionChip }}
    </span>

    <!-- Live encounter — mobile: navigate to encounter view -->
    <AppButton
      v-if="anyRunning"
      :to="{ name: 'player-encounter' }"
      variant="tinted"
      tone="success"
      emphasis="soft"
      size="sm"
      class="md:hidden relative"
    >
      <span
        v-if="needsRoll"
        class="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-destructive"
        aria-label="Roll your initiative"
      />
      <span class="relative flex h-2 w-2 shrink-0">
        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-tone-success opacity-75" />
        <span class="relative inline-flex rounded-full h-2 w-2 bg-tone-success" />
      </span>
      Live
    </AppButton>

    <!-- Live encounter — tablet+: toggle the encounter sidebar -->
    <AppButton
      v-if="anyRunning"
      variant="tinted"
      tone="success"
      :emphasis="playerUi.encounterPanelOpen ? 'strong' : 'soft'"
      size="sm"
      class="hidden md:flex"
      @click="playerUi.encounterPanelOpen = !playerUi.encounterPanelOpen"
    >
      <span class="relative flex h-2 w-2 shrink-0">
        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-tone-success opacity-75" />
        <span class="relative inline-flex rounded-full h-2 w-2 bg-tone-success" />
      </span>
      Live
    </AppButton>

    <!-- Only for someone looking after another player's character (#1059). -->
    <CharacterSwitcher />

    <!-- The advantage pick, from any player page (#1437 t11). -->
    <RollWithChip />

    <DiceRoller />

    <!-- The rail and the sidebar have their own way into Search. With no campaign there is nothing to search: what it
         finds is on pages the guard sends such a player home from. -->
    <AppButton
      v-if="nav === 'bar'"
      variant="ghost"
      size="icon-xs"
      class="pointer-coarse:min-w-11"
      tooltip="Search"
      ariaLabel="Search"
      :icon="IconSearch"
      icon-size="md"
      data-testid="header-search"
      @click="emit('open-search')"
    />

    <!-- Beside Search, and placed the same way: the rail and the sidebar have their own. A phone has no room for it here
         beside the page's name, so there it is in the More sheet. -->
    <AppButton
      v-if="canOpenFamiliar && nav === 'bar'"
      variant="ghost"
      size="icon-xs"
      class="max-sm:hidden"
      tooltip="Familiar"
      ariaLabel="Familiar"
      :icon="IconAsk"
      icon-size="md"
      :active="ask.open"
      :aria-pressed="ask.open"
      data-testid="header-familiar"
      @click="ask.togglePanel()"
    />

    <ChatButton size="icon-xs" />

    <!-- Hamburger menu -->
    <div class="relative">
      <AppButton
        variant="ghost"
        size="icon-xs"
        tooltip="Menu"
        data-tour="account-menu"
        :icon="IconMenu"
        icon-size="md"
        @click="emit('toggle-menu')"
      />
    </div>
  </header>
</template>

<script setup lang="ts">
/**
 * The player portal's top bar: the page's name and way back, the wordmark and
 * campaigns button, the table's state, and the search, chat and account triggers.
 *
 * A full-screen phone route (meta.fullscreenMobile, e.g. a handout in the
 * reader) brings its own header and back button, as it does under
 * DefaultLayout, so the layout does not render this there.
 *
 * The live fight is the layout's subscription (it outlives this bar), so it
 * arrives as props.
 */
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { historyBack } from "@/lib/historyBack";
import BrandLogo from "@/components/brand/BrandLogo.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import DiceRoller from "@/components/common/dice/DiceRoller.vue";
import ChatButton from "@/components/layout/ChatButton.vue";
import CharacterSwitcher from "@/components/player/caretaking/CharacterSwitcher.vue";
import RollWithChip from "@/components/player/RollWithChip.vue";
import { formatSessionElapsed, usePlayerSessionState } from "@/composables/campaign/useCampaignSession";
import { campaignDateLabel } from "@/lib/calendar/gameDate";
import { IconAsk, IconCalendarDays, IconChevronLeft, IconChevronUp, IconMenu, IconSearch } from "@/lib/icons";
import { prefersReducedMotion } from "@/lib/motion";
import { sessionShortLabel } from "@/lib/sessions/sessionLabel";
import { useSidebarFold } from "@/composables/layout/useSidebarFold";
import type { PlayerNavMode } from "@/composables/player/usePlayerNavMode";
import { useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";
import { useCalendarStore } from "@/stores/calendar";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";
import { usePlayerUiStore } from "@/stores/ui/player";

const { campaignName, characterName, anyRunning, needsRoll, nav } = defineProps<{
  campaignName: string;
  characterName: string | null;
  anyRunning: boolean;
  needsRoll: boolean;
  /** The nav the layout wears; null for a player with no campaign, who gets none. */
  nav: PlayerNavMode | null;
}>();

const emit = defineEmits<{ "toggle-menu": []; "open-search": [] }>();

const route = useRoute();
const router = useRouter();
const { folded } = useSidebarFold();
const appUi = useAppUiStore();
const ask = useAskUiStore();
const canOpenFamiliar = useCanOpenPlayerFamiliar();
const playerUi = usePlayerUiStore();
const campaign = useCampaignStore();

const wordmarkShown = computed(() => nav !== "sidebar" || folded.value);
const pageTitle = computed(() => (typeof route.meta.title === "string" ? route.meta.title : null));
const onHome = computed(() => route.name === "play-home");
// The narrowest width the date is drawn at.
const dateFrom = computed(() => {
  if (!wordmarkShown.value || !pageTitle.value) return "lg:inline-flex";
  return anyRunning ? "xl:inline-flex" : "min-[66rem]:inline-flex";
});
const titleOnOwnLine = computed(() => anyRunning && !!pageTitle.value && !onHome.value);
// A sub-page names the page it belongs to (`meta.back`), and the bar draws the way back. With no nav, every other
// page still needs one, to Home.
const backTo = computed(() => {
  // A picker is opened from more than one page (the editor, a notice, Features), and a player with no campaign has no
  // Character page to be sent to: it goes back where it was opened from (`meta.backToOrigin`).
  if (route.meta.backToOrigin) {
    const from = historyBack(router);
    if (from?.startsWith("/play")) return from;
    if (nav === null) return "/play/home";
  }
  if (typeof route.meta.back === "string") return route.meta.back;
  return nav === null && !onHome.value ? "/play/home" : null;
});

const { data: playerSession } = usePlayerSessionState(() => campaign.activeCampaignId);
const reducedMotion = prefersReducedMotion();
const sessionLive = computed(() => playerSession.value?.isRunning === true);
const sessionSince = computed(() => {
  const elapsed = formatSessionElapsed(playerSession.value?.startedAt ?? null);
  return elapsed ? `Running for ${elapsed}` : "The table is sitting";
});
const sessionChip = computed(() =>
  playerSession.value && playerSession.value.number !== null
    ? `${sessionShortLabel({ number: playerSession.value.number })} live`
    : "Session live",
);

const calendarStore = useCalendarStore();
// Hidden until the DM has chosen a calendar (#1437 y7).
const todayLabel = computed(() =>
  campaignDateLabel(calendarStore.adapter, campaign.todayYear, campaign.todayMonth, campaign.todayDay),
);
</script>
