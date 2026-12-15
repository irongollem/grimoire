import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { SessionPlanRow } from "@/types/session.types";
import { NO_PLAN } from "@/test/sessionPlan";

const rows = ref<SessionPlanRow[] | undefined>();
const cadence = ref<null | undefined>();
vi.mock("@/composables/sessions/useCampaignSessions", () => ({ useAllCampaignSessions: () => ({ data: rows }) }));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({ useSessionCadence: () => ({ data: cadence }) }));
vi.mock("@/composables/calendar/useLocalToday", () => ({ useLocalToday: () => ref("2026-12-13") }));

import { useSessionStartTarget } from "./useSessionStartTarget";

const planned: SessionPlanRow = {
  ...NO_PLAN,
  id: "planned-1",
  campaign_id: "campaign-1",
  number: 15,
  title: "The Sunken Bell",
  played_on: null,
  started_at: null,
  ended_at: null,
  schedule_status: "confirmed",
  scheduled_on: "2026-12-13",
} as SessionPlanRow;

beforeEach(() => {
  rows.value = undefined;
  cadence.value = undefined;
});

describe("useSessionStartTarget", () => {
  // Proposing from a half-read log would miss tonight's plan and start a second session beside it.
  it.each([
    ["the log", undefined, null],
    ["the rhythm", [planned], undefined],
  ])("proposes nothing until %s has arrived", (_name, log, rhythm) => {
    rows.value = log;
    cadence.value = rhythm;
    const start = useSessionStartTarget();
    expect(start.ready).toBe(false);
    expect(start.options).toEqual({});
    expect(start.number).toBeNull();
  });

  it("proposes tonight's scheduled row once both are read", () => {
    const start = useSessionStartTarget();
    rows.value = [planned];
    cadence.value = null;
    expect(start.ready).toBe(true);
    expect(start.options).toEqual({ number: 15, title: "The Sunken Bell", sessionId: "planned-1" });
    expect([start.number, start.title]).toEqual([15, "The Sunken Bell"]);
  });
});
