<template>
  <div v-if="players.length > 0">
    <!-- A row of initials: the plan row on the timeline. The name and the answer travel in the title and the
         screen-reader text, so the colour is never the only carrier. -->
    <ul v-if="compact" class="flex flex-wrap items-center gap-1" aria-label="Who is coming">
      <li
        v-for="p in answers"
        :key="p.userId"
        :title="`${p.name}: ${p.label}`"
        class="flex h-6 min-w-6 items-center justify-center rounded-full border px-1 text-caption font-semibold"
        :class="CHIP_CLASS[p.state]"
      >
        {{ initialOf(p.name) }}<span class="sr-only"> {{ p.name }}: {{ p.label }}</span>
      </li>
    </ul>

    <section v-else class="space-y-2" aria-label="Who is coming">
      <h3 class="text-label-lg font-semibold text-foreground">Who is coming</h3>
      <p class="text-caption text-muted-foreground">
        {{ tally.yes }} of {{ tally.total }} said yes<template v-if="tally.answered < tally.total">
          · {{ tally.total - tally.answered }} not answered yet</template
        >
      </p>
      <ul class="grid gap-1.5 sm:grid-cols-2">
        <li v-for="p in answers" :key="p.userId" class="flex items-center gap-2 text-body text-foreground">
          <span class="h-2 w-2 shrink-0 rounded-full" :class="DOT_CLASS[p.state]" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ p.name }}</span>
          <span class="text-caption text-muted-foreground">{{ p.label }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useAllSessionAvailability, useSessionAbsences } from "@/composables/sessions/useSessionSchedule";
import { rsvpTally } from "@/lib/sessions/sessionSchedule";

/**
 * Who said yes, no, or nothing yet to one planned session, player by player (the DM's view of the RSVPs the
 * players give from the Hearth or the emailed link). `date` is the evening, so a player who told the table they
 * are away that day reads as such while they have not answered. `compact` is the row of initials on the timeline;
 * without it the list is the one on the session's own page.
 */
const { sessionId, date, compact = false } = defineProps<{
  sessionId: string;
  /** The evening's "YYYY-MM-DD", for the absences players gave. */
  date: string | null;
  compact?: boolean;
}>();

type AnswerState = "yes" | "no" | "away" | "open";

const CHIP_CLASS: Record<AnswerState, string> = {
  yes: "border-elven-green/60 bg-elven-green/15 text-foreground",
  no: "border-destructive/60 bg-destructive/10 text-foreground",
  away: "border-border bg-muted text-muted-foreground",
  open: "border-dashed border-border text-muted-foreground",
};
const DOT_CLASS: Record<AnswerState, string> = {
  yes: "bg-elven-green",
  no: "bg-destructive",
  away: "bg-muted-foreground/60",
  open: "bg-muted-foreground/30",
};

const { data: members } = useCampaignMembers();
const { data: availability } = useAllSessionAvailability();
const { data: absences } = useSessionAbsences();

const players = computed(() => (members.value ?? []).filter((m) => m.role === "player"));

const answers = computed(() =>
  players.value.map((m) => {
    const row = (availability.value ?? []).find((a) => a.session_id === sessionId && a.user_id === m.user_id);
    const away = date !== null && (absences.value ?? []).some((a) => a.user_id === m.user_id && a.absent_on === date);
    const state: AnswerState = row ? (row.available ? "yes" : "no") : away ? "away" : "open";
    const label = { yes: "Yes", no: "No", away: "Away that day", open: "No answer yet" }[state];
    return { userId: m.user_id, name: m.display_name || "(unnamed)", state, label };
  }),
);

const tally = computed(() => rsvpTally(availability.value ?? [], sessionId, players.value.length));

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}
</script>
