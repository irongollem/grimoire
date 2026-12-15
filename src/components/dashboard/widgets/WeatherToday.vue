<template>
  <div v-if="source && today" class="flex flex-col gap-3" data-testid="weather-today">
    <div class="flex items-center gap-3">
      <WeatherGlyph :weather="today.weather" class="h-9 w-9 shrink-0 text-muted-foreground" />
      <div class="min-w-0">
        <p class="text-heading-sm font-semibold text-foreground">
          {{ TEMPERATURE_LABELS[today.weather.temperature] }}
        </p>
        <p class="text-caption text-muted-foreground">{{ describeWeather(today.weather) }}</p>
      </div>
    </div>

    <p class="truncate text-eyebrow uppercase text-muted-foreground">
      <DashboardName
        kind="location"
        :id="auth.isDM && source.placeName !== null ? source.sourceId : null"
        :name="source.placeName ?? 'Campaign climate'"
        class="text-eyebrow uppercase text-muted-foreground"
      />
      · {{ CLIMATE_LABELS[source.climate] }}
      <span v-if="todayPin" class="normal-case"> · {{ todayPin.kind === "set" ? "set by you" : "rerolled" }}</span>
    </p>

    <WeatherHazardList :hazards="hazards" />

    <WeatherPinEditor
      v-if="editing && auth.isDM"
      :key="`${campaign.todayYear}-${campaign.todayMonth}-${campaign.todayDay}`"
      :weather="today.weather"
      :climate="source.climate"
      :has-pin="!!todayPin"
      :pending="pending"
      @set="apply(setToday, $event)"
      @reroll="apply(rerollToday)"
      @clear="apply(clearToday)"
    />

    <CalendarSkyLine
      :year="campaign.todayYear"
      :month="campaign.todayMonth"
      :day="campaign.todayDay"
    />

    <ol v-if="forecast.length" class="grid grid-flow-col auto-cols-fr gap-1 border-t border-border pt-3">
      <li
        v-for="(d, i) in forecast"
        :key="`${d.date.year}-${d.date.month}-${d.date.day}`"
        class="flex min-w-0 flex-col items-center gap-1 text-center"
      >
        <span class="max-w-full truncate text-label uppercase text-muted-foreground">{{ dayLabel(d.date, i) }}</span>
        <WeatherGlyph :weather="d.weather" class="h-4 w-4 text-muted-foreground" />
        <span class="max-w-full truncate text-caption text-foreground">{{ TEMPERATURE_LABELS[d.weather.temperature] }}</span>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import CalendarSkyLine from "@/components/calendar/CalendarSkyLine.vue";
import WeatherGlyph from "@/components/calendar/WeatherGlyph.vue";
import WeatherHazardList from "@/components/calendar/WeatherHazardList.vue";
import DashboardName from "@/components/dashboard/DashboardName.vue";
import { useTodayWeather, useWeatherForecast, useWeatherHazards, useWeatherSource } from "@/composables/calendar/useTodayWeather";
import { useWeatherPins } from "@/composables/calendar/useWeatherPins";
import { useToast } from "@/composables/useToast";
import type { CalendarDate } from "@/lib/calendar/dayMath";
import { CLIMATE_LABELS, TEMPERATURE_LABELS, describeWeather } from "@/lib/calendar/weather";
import { useCalendarStore } from "@/stores/calendar";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import WeatherPinEditor from "./WeatherPinEditor.vue";

/**
 * Today's sky where the party is, and the next five days of it (#1088): the body the dashboard's Weather widget and the
 * Familiar's Weather card (#1449) both draw. All of it is computed locally from the calendar, so there is nothing to poll
 * or to ring for. The place, seed and climate come from `useWeatherSource`, the same resolution the Session widget and the
 * calendar use, so they cannot disagree. Hazards the weather justifies show under today. The DM's editor (pin, reroll,
 * clear: `useWeatherPins`) opens when the caller says `editing`; a player is never offered it. Draws nothing without a
 * source and a day, which the caller says in its own words (`weatherEmptyText`). It writes only when a button is pressed.
 */
const { editing = false } = defineProps<{ editing?: boolean }>();

const campaign = useCampaignStore();
const calendar = useCalendarStore();
const source = useWeatherSource();
const today = useTodayWeather();
const forecast = useWeatherForecast(5);
const hazards = useWeatherHazards();
const auth = useAuthStore();
const toast = useToast();
const { todayPin, pending, setToday, rerollToday, clearToday } = useWeatherPins();

async function apply<A extends unknown[]>(write: (...args: A) => Promise<void>, ...args: A) {
  try {
    await write(...args);
  } catch (e) {
    toast.error(toast.fromError(e, "Could not change the weather."));
  }
}

/** "Tomorrow", then the day and a short month; the strip is five narrow columns. */
function dayLabel(date: CalendarDate, index: number): string {
  if (index === 0) return "Tomorrow";
  const month = calendar.adapter.months[date.month - 1]?.name ?? "";
  return `${date.day} ${month.slice(0, 3)}`;
}
</script>
