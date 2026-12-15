<template>
  <div class="mx-auto w-full max-w-xl pb-8 lg:max-w-6xl">
    <header class="mb-4 px-1">
      <!-- The phone header already names the page; wider screens have no such title. -->
      <p class="hidden text-eyebrow text-muted-foreground md:block">Hearth</p>
      <h1 class="hearth-title text-heading-lg leading-tight md:text-display">{{ campaignName }}</h1>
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

    <!-- At the table. DOM order is the phone's reading order; from lg the
         three wrappers are columns: [vitals, spellcasting] [checks]
         [waiting, right now, session note]. -->
    <div v-else-if="isRunning" class="hearth-board hearth-stack hearth-live">
      <HearthLiveBanner :started-at="startedAt" :member-id="member.id" :number="session?.number ?? null" :title="session?.title ?? null" />
      <!-- A character handed over (#1059): what the sheet says, with its button. -->
      <CharacterCaretakingNotice :member="member" class="hearth-wide torn hearth-paper" />
      <HearthTableQuestions :member="member" class="hearth-wide" />
      <HearthLevelToSpend class="hearth-wide" />
      <div class="hearth-col">
        <HearthWhileAway :member="member" active-only />
        <HearthVitals :member="member" />
        <HearthSpellcasting :member="member" />
      </div>
      <div class="hearth-col">
        <HearthChecks :member="member" />
      </div>
      <div class="hearth-col">
        <HearthWaiting :started-at="startedAt" />
        <HearthRightNow />
        <HearthQuickNote :started-at="startedAt" />
      </div>
    </div>

    <!-- Between sessions: [date, character] [next session, new for you]
         [quests, notes], which read top to bottom as the phone order. -->
    <div v-else class="hearth-board hearth-stack">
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
import { computed } from "vue";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import HearthChecks from "@/components/player/hearth/HearthChecks.vue";
import HearthCharacterCard from "@/components/player/hearth/HearthCharacterCard.vue";
import HearthDateStrip from "@/components/player/hearth/HearthDateStrip.vue";
import HearthFirstVisit from "@/components/player/hearth/HearthFirstVisit.vue";
import HearthLevelToSpend from "@/components/player/hearth/HearthLevelToSpend.vue";
import HearthLiveBanner from "@/components/player/hearth/HearthLiveBanner.vue";
import HearthNewForYou from "@/components/player/hearth/HearthNewForYou.vue";
import HearthNextSession from "@/components/player/hearth/HearthNextSession.vue";
import HearthNotes from "@/components/player/hearth/HearthNotes.vue";
import HearthQuests from "@/components/player/hearth/HearthQuests.vue";
import HearthQuickNote from "@/components/player/hearth/HearthQuickNote.vue";
import HearthRightNow from "@/components/player/hearth/HearthRightNow.vue";
import HearthTableQuestions from "@/components/player/hearth/HearthTableQuestions.vue";
import HearthSpellcasting from "@/components/player/hearth/HearthSpellcasting.vue";
import HearthVitals from "@/components/player/hearth/HearthVitals.vue";
import HearthWaiting from "@/components/player/hearth/HearthWaiting.vue";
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
import { useCalendarStore } from "@/stores/calendar";
import { isBlankCalendar } from "@/settings/index";
import { useTableUiStore } from "@/aiTable/public/table";
import type { PartyMember } from "@/types/party.types";

/**
 * The player's home: three states picked for them, never toggled. No character
 * yet is the first-visit page; a running session is the at-the-table page; any
 * other time is between sessions. Phones get one column; from `lg` (tablets,
 * which players mostly hold in landscape) the same sections form three
 * columns. The columns are grouped so that reading them in DOM order is the
 * phone's order too: focus and screen-reader order never differ from what is
 * on screen, which an `order`-based reshuffle would break.
 */
const auth = useAuthStore();
const tableUi = useTableUiStore();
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

// Start the sections' reads with the view, not when the sections mount. The
// sections wait behind `isSettling` (party, then session), which put these a
// full round late although each needs only the campaign, the member id or the
// calendar year, all known from the first round. The sections call the same
// hooks with the same arguments and so read these cache entries; this only
// moves when the requests start. Reads whose arguments come from the late
// responses (species by id, the wild-shape beast, stored item refs resolved
// from the inventory, unread markers over the quests) stay in their sections.
useCharacterClasses(memberId);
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
const isRunning = computed(() => session.value?.isRunning === true);
const startedAt = computed(() => session.value?.startedAt ?? null);
</script>

<style scoped>
.hearth-title {
  margin: 0;
  font-family: "Cinzel", Georgia, serif;
}

/* The board the notices are pinned to; its ground and edge live in
   hearth-paper.css with the papers. A phone has no board (maintainer, 14 Oct
   2026): the papers sit on the page, which the narrow screen cannot spare a
   frame of padding from. */
@media (min-width: 48rem) {
  .hearth-board {
    padding: 1rem;
    border-radius: 0.75rem;
  }
}

/* Phone: the column wrappers vanish and every section is an item of one flex
   column, in DOM order. From lg the wrappers become real columns. */
.hearth-stack {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.hearth-col {
  display: contents;
}

@media (min-width: 64rem) {
  .hearth-board {
    padding: 1.25rem;
  }
  .hearth-stack {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
  }
  .hearth-col {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
  }
  .hearth-live > :first-child,
  .hearth-wide {
    grid-column: 1 / -1;
  }
}
</style>
