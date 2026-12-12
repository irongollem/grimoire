<template>
  <div class="space-y-6">

    <!-- Current date hero, once the DM has chosen a calendar (#1437 y7) -->
    <div v-if="currentDateLabel" class="rounded-lg border border-border bg-card px-5 py-4 flex flex-wrap items-center gap-4">
      <IconCalendarDays class="h-8 w-8 text-primary shrink-0" />
      <div>
        <p class="text-label-lg font-semibold text-muted-foreground uppercase mb-0.5">
          Current In-Game Date
        </p>
        <p class="text-heading-lg font-bold text-foreground">
          {{ currentDateLabel }}
        </p>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="isLoading" class="flex justify-center py-12">
      <LoadingSpinner />
    </div>

    <EmptyState
      v-else-if="nothingToShow"
      title="No calendar yet"
      description="Your DM has not chosen a calendar for this campaign. The date and the events they share will appear here once they do."
    />

    <template v-else>
      <!-- Chronicle timeline (primary) -->
      <div>
        <p class="text-label-lg font-semibold text-muted-foreground mb-3">
          CHRONICLE
        </p>
        <CalendarTimeline
          :events-override="playerEvents"
          :read-only="true"
        />
      </div>

      <!-- Month grid -->
      <div>
        <p class="text-label-lg font-semibold text-muted-foreground mb-3">
          CALENDAR
        </p>
        <CalendarGrid
          :events-override="playerEvents"
          :read-only="true"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconCalendarDays } from '@/lib/icons';
import { useCalendarStore } from "@/stores/calendar";
import { useCampaignStore } from "@/stores/campaign";
import { campaignDateLabel } from "@/lib/calendar/gameDate";
import { usePlayerCalendarEventsRange } from "@/composables/calendar/useCalendarEvents";
import CalendarTimeline from "@/components/calendar/CalendarTimeline.vue";
import CalendarGrid from "@/components/calendar/CalendarGrid.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import { isBlankCalendar } from "@/settings/index";

const calendar = useCalendarStore();
const campaign = useCampaignStore();

// Fetch a 3-year window around the current year so the timeline has context
const startYear = computed(() => calendar.currentYear - 1);
const endYear = computed(() => calendar.currentYear + 1);
const { data: playerEvents, isLoading } = usePlayerCalendarEventsRange(startYear, endYear);

// The hero shows the real campaign date (campaign.todayYear/Month/Day), not the
// month-grid browsing cursor (calendar.currentYear/Month) — those are separate
// concepts and only the grid below should follow the browse cursor.
// None until the DM chooses a calendar: the blank one read "Month 1 1, 1" (#1437 y7).
const currentDateLabel = computed(() =>
  campaignDateLabel(calendar.adapter, campaign.todayYear, campaign.todayMonth, campaign.todayDay),
);
// With no calendar chosen and nothing shared, the timeline and the grid would only draw the blank
// calendar's invented months around a "Today" nobody set. Events the DM did share on it still show.
// Only once the events are in: unread is not none (a pending query reports no loading while it waits
// to be enabled), and saying "No calendar yet" before shared events land is a flash of the wrong page.
const nothingToShow = computed(
  () => isBlankCalendar(calendar.adapter) && playerEvents.value !== undefined && playerEvents.value.length === 0,
);
</script>
