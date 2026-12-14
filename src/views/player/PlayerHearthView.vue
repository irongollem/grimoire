<template>
  <!-- The columns follow the room the page has, not the window: an open fight panel takes a third of a tablet. -->
  <div class="hearth-page mx-auto w-full max-w-xl pb-8 lg:max-w-6xl">
    <header class="mb-4 px-1">
      <!-- The phone header already names the page; wider screens have no such title. -->
      <p class="hidden text-eyebrow text-muted-foreground md:block">Hearth</p>
      <h1 class="hearth-title text-heading-lg leading-tight md:text-display">
        <!-- A DM playing a character switches campaigns from their own sidebar. -->
        <span v-if="tableUi.playingAs">{{ campaignName }}</span>
        <button
          v-else
          type="button"
          class="inline-flex items-center gap-2 text-left pointer-coarse:min-h-11"
          aria-haspopup="dialog"
          @click="appUi.playerCampaignsOpen = true"
        >
          <span>{{ campaignName }}</span>
          <IconChevronDown class="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </h1>
      <p v-if="member" class="text-caption text-muted-foreground">{{ identity }}</p>
    </header>

    <!-- Not settled yet: a returning player must not see the welcome page flash
         before their own Hearth, nor the between-sessions page before the table. -->
    <BannerLoader v-if="isSettling" class="mx-auto my-12 h-8" />

    <p
      v-else-if="memberId && partyFailed"
      class="py-12 text-center text-body italic text-muted-foreground"
      role="alert"
    >
      Your character did not load. Reload to try again.
    </p>

    <HearthFirstVisit v-else-if="!member" class="hearth-board" />

    <HearthAtTheTable v-else-if="isRunning" :member="member" :started-at="startedAt" :session-number="session?.number ?? null" :session-title="session?.title ?? null" />

    <!-- Between sessions: [date, character] [next session, new for you]
         [quests, notes], which read top to bottom as the phone order. -->
    <div v-else class="hearth-board hearth-stack">
      <!-- A rest can be called outside a session; with no call the card draws nothing. -->
      <div class="hearth-wide hearth-rest">
        <HearthRestCard v-if="restMounted" :member="member" />
      </div>
      <CharacterCaretakingNotice :member="member" class="hearth-wide torn hearth-paper" />
      <HearthTableQuestions :member="member" class="hearth-wide" />
      <HearthLevelToSpend class="hearth-wide" />
      <div class="hearth-col">
        <HearthWhileAway :member="member" />
        <!-- No date until the DM chooses a calendar (#1437 y7): the blank one reads "1 Month 1". -->
        <HearthDateStrip v-if="hasCalendar" />
        <HearthCharacterCard :member="member" />
      </div>
      <div class="hearth-col">
        <HearthNextSession />
        <HearthNewForYou />
      </div>
      <div class="hearth-col">
        <HearthQuests />
        <HearthNotes />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import { useLazyMount } from "@/composables/useLazyMount";
import { IconChevronDown } from "@/lib/icons";
import { classLabel } from "@/lib/party/classLabel";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import HearthCharacterCard from "@/components/player/hearth/HearthCharacterCard.vue";
import HearthDateStrip from "@/components/player/hearth/HearthDateStrip.vue";
import HearthFirstVisit from "@/components/player/hearth/HearthFirstVisit.vue";
import HearthLevelToSpend from "@/components/player/hearth/HearthLevelToSpend.vue";
import HearthNewForYou from "@/components/player/hearth/HearthNewForYou.vue";
import HearthNextSession from "@/components/player/hearth/HearthNextSession.vue";
import HearthNotes from "@/components/player/hearth/HearthNotes.vue";
import HearthQuests from "@/components/player/hearth/HearthQuests.vue";
import HearthTableQuestions from "@/components/player/hearth/HearthTableQuestions.vue";
import HearthWhileAway from "@/components/player/hearth/HearthWhileAway.vue";
import CharacterCaretakingNotice from "@/components/player/caretaking/CharacterCaretakingNotice.vue";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { usePlayerCalendarEventsRange } from "@/composables/calendar/useCalendarEvents";
import {
  useAllSessionAvailability,
  useSessionAbsences,
  useSessionCadence,
} from "@/composables/sessions/useSessionSchedule";
import { usePlayerSessions } from "@/composables/sessions/usePlayerSessions";
import { useMyRecentNotes } from "@/composables/notes/useMyRecentNotes";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { usePlayerQuestBeats } from "@/composables/quests/useQuestFlow";
import { usePlayerVisibleQuests } from "@/composables/quests/useQuests";
import { usePlayerSessionState } from "@/composables/campaign/useCampaignSession";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";
import { useCalendarStore } from "@/stores/calendar";
import { isBlankCalendar } from "@/settings/index";
import { useTableUiStore } from "@/aiTable/public/table";
import "@/components/player/hearth/hearth-layout.css";
import type { PartyMember } from "@/types/party.types";

// Everything a running session draws is one chunk, so none of it loads with the between-sessions page.
const HearthAtTheTable = defineAsyncComponent(() => import("@/components/player/hearth/HearthAtTheTable.vue"));
// The rest card brings the whole rest dialog with it, so it loads with the first call and no sooner.
const HearthRestCard = defineAsyncComponent(() => import("@/components/player/hearth/HearthRestCard.vue"));

/**
 * The player's home: three states picked for them, never toggled. No character
 * yet is the first-visit page; a running session is the at-the-table page; any
 * other time is between sessions. Phones get one column in DOM order; from `lg`
 * (tablets, which players mostly hold in landscape) the sections form three
 * columns. Between sessions the columns are consecutive runs of that order. At
 * the table they are placed by grid instead: the phone reads in the order of a
 * turn, which puts "Right now" and the note last, while the tablet frame shows
 * them under "Waiting for you" in the first column, so there the keyboard visits
 * them after the other two columns.
 */
const auth = useAuthStore();
const tableUi = useTableUiStore();
const appUi = useAppUiStore();
const campaign = useCampaignStore();
const calendar = useCalendarStore();
const hasCalendar = computed(() => !isBlankCalendar(calendar.adapter));

const campaignName = computed(() => campaign.activeCampaign?.name ?? "Hearth");

// Resolved exactly as the character sheet does, so a DM playing a character sees
// that character's Hearth.
const { data: party, isError: partyFailed } = useActiveParty();
const memberId = computed(() => (tableUi.playingAsMemberId ?? auth.linkedPartyMemberId));
const member = computed<PartyMember | null>(() =>
  memberId.value && party.value ? (party.value.find((m) => m.id === memberId.value) ?? null) : null,
);

const { data: session, isError: sessionFailed } = usePlayerSessionState(() => campaign.activeCampaignId);
// Settled means answered: first visit is only true of a loaded party with no
// character in it, and the table view only of a loaded session state.
const isSettling = computed(
  () =>
    (!!memberId.value && !party.value && !partyFailed.value) ||
    (!!member.value && !!campaign.activeCampaignId && !session.value && !sessionFailed.value),
);

const isRunning = computed(() => session.value?.isRunning === true);
const startedAt = computed(() => session.value?.startedAt ?? null);

// Start the sections' reads with the view, not when the sections mount. The
// sections wait behind `isSettling` (party, then session), which put these a
// full round late although each needs only the campaign, the member id or the
// calendar year, all known from the first round. The sections call the same
// hooks with the same arguments and so read these cache entries; this only
// moves when the requests start. Reads whose arguments come from the late
// responses (species by id, the wild-shape beast, stored item refs resolved
// from the inventory, unread markers over the quests) stay in their sections.
const { data: classRows } = useCharacterClasses(memberId);
// What the character's armour class is worked out from: the gear, and this character's own features (the reads the header's Jack of All Trades makes), never the campaign's.
useWornGear();
useMemberGrants(member);
usePlayerVisibleQuests();
usePlayerQuestBeats();
usePlayerSessions();
useAllSessionAvailability();
useSessionCadence();
useSessionAbsences();
useCampaignMembers();
usePlayerCalendarEventsRange(
  computed(() => campaign.todayYear),
  computed(() => campaign.todayYear + 1),
);
// The Hearth does not mount the notes list when playing a character (they are the
// player's private notes), so neither may this read.
useMyRecentNotes(3, () => !tableUi.playingAs);

// Latched: the call clears as the rest is taken, and the saves and recharged items that follow are the card's to show.
const restMounted = useLazyMount(computed(() => !!member.value?.rest_called));

/** "Bram, Fighter 4 (Battle Master)". Several classes already carry their levels. */
const identity = computed(() => {
  const m = member.value;
  if (!m) return "";
  const rows = classRows.value;
  const only = rows?.length === 1 ? rows[0] : undefined;
  const label = classLabel(only ? [{ ...only, class_name: `${only.class_name} ${only.levels}` }] : rows, { subclass: true });
  return label ? `${m.name}, ${label}` : m.name;
});
</script>

<style scoped>
.hearth-title {
  margin: 0;
  font-family: "Cinzel", Georgia, serif;
}
</style>
