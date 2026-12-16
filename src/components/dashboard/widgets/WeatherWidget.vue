<template>
  <DashboardWidget
    title="Weather"
    :empty="!source || !today"
    :empty-text="weatherEmptyText(source)"
  >
    <template v-if="auth.isDM && source && today" #action>
      <AppButton
        variant="link"
        size="inline-xs"
        :label="editing ? 'Done' : 'Change'"
        :aria-expanded="editing"
        @click="editing = !editing"
      />
    </template>
    <WeatherToday v-if="source && today" class="px-4 py-3" :editing="editing" />
  </DashboardWidget>
</template>

<script setup lang="ts">
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useTodayWeather, useWeatherSource } from "@/composables/calendar/useTodayWeather";
import { weatherEmptyText } from "@/lib/calendar/weather";
import { useAuthStore } from "@/stores/auth";
import DashboardWidget from "../DashboardWidget.vue";
import WeatherToday from "./WeatherToday.vue";

/**
 * Today's sky where the party is, and the next five days of it (#1088). The body is `WeatherToday`, which the Familiar's
 * Weather card draws too; this is its dashboard frame. Only the DM gets "Change", which opens the pin editor inside it.
 */
const source = useWeatherSource();
const today = useTodayWeather();
const auth = useAuthStore();

// The DM's inline editor. Changing the sky rewrites the campaign's pins, so
// every other screen (calendar, Hearth, Session widget) follows on its own.
const editing = ref(false);
</script>
