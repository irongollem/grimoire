<template>
  <section class="flex flex-col gap-2.5 border border-border bg-card px-3 py-2.5" aria-label="Weather" data-testid="ask-weather-card">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-label-lg font-semibold text-gold-500">Weather</h3>
      <AppButton
        v-if="auth.isDM && source && today"
        variant="link"
        size="inline-xs"
        :label="editing ? 'Done' : 'Change'"
        :aria-expanded="editing"
        data-testid="ask-weather-change"
        @click="editing = !editing"
      />
    </div>
    <p v-if="!source || !today" class="text-body text-muted-foreground" data-testid="ask-weather-empty">{{ weatherEmptyText(source) }}</p>
    <WeatherToday v-else :editing="editing" />
  </section>
</template>

<script setup lang="ts">
/**
 * The Weather card (#1449 round 4a, shelf row "by climate and season"): today's sky where the party is, the next five
 * days and the hazards, drawn by `WeatherToday` like the dashboard's widget. It is the #1086 system, not a roller of the
 * Grimoire Tables book: the weather is computed from the calendar, the climate and a stored pin, so a second generator
 * would be a second copy of that fact. The DM's "Change" opens the widget's own editor (Set for today, Reroll from today,
 * Back to the pattern, the last only with a pin); a player is never offered it. Opening the card writes nothing.
 */
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import WeatherToday from "@/components/dashboard/widgets/WeatherToday.vue";
import { useTodayWeather, useWeatherSource } from "@/composables/calendar/useTodayWeather";
import { weatherEmptyText } from "@/lib/calendar/weather";
import { useAuthStore } from "@/stores/auth";

const auth = useAuthStore();
const source = useWeatherSource();
const today = useTodayWeather();
const editing = ref(false);
</script>
