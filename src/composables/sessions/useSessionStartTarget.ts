import { computed, reactive } from "vue";
import { useLocalToday } from "@/composables/calendar/useLocalToday";
import type { StartSessionOptions } from "@/composables/campaign/useCampaignSession";
import { useAllCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { useSessionCadence } from "@/composables/sessions/useSessionSchedule";
import { pickStartTarget, startOptionsOf } from "@/lib/sessions/startTarget";

/**
 * The session "Start session" would propose right now, for every surface that starts one or says it will.
 *
 * Until the log and the rhythm have both arrived `ready` is false, `number` and `title` are null and `options`
 * is empty: a half-read log would otherwise propose a new session on an evening that already has one planned.
 */
export function useSessionStartTarget() {
  const { data: rows } = useAllCampaignSessions();
  const { data: cadence } = useSessionCadence();
  const today = useLocalToday();

  // `cadence` is null for a campaign without a rhythm; only undefined means not read yet.
  const ready = computed(() => rows.value !== undefined && cadence.value !== undefined);
  const target = computed(() => pickStartTarget({ rows: rows.value ?? [], cadence: cadence.value, today: today.value }));
  const options = computed<StartSessionOptions>(() => (ready.value ? startOptionsOf(target.value.default) : {}));

  return reactive({
    ready,
    /** Every choice and the default among them, for the Start dialog. */
    target,
    number: computed(() => options.value.number ?? null),
    title: computed(() => options.value.title ?? null),
    options,
  });
}
