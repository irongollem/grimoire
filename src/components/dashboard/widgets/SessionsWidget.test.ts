import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import type { SessionCadence } from "@/types/scheduling.types";
import type { CampaignSession } from "@/types/session.types";

vi.mock("vue-router", async (orig) => ({ ...(await orig<typeof import("vue-router")>()), useRouter: () => ({ push: vi.fn() }) }));

const rows = ref<CampaignSession[]>([]);
const cadence = ref<SessionCadence | null>(null);
const held = (all: CampaignSession[]) => all.filter((r) => r.played_on !== null || r.started_at !== null);

vi.mock("@/composables/sessions/useCampaignSessions", () => ({
  useAllCampaignSessions: () => ({ data: rows }),
  useCampaignSessions: () => ({ data: { get value() { return held(rows.value); } } }),
}));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({ useSessionCadence: () => ({ data: cadence }) }));
vi.mock("@/composables/sessions/useSessionActions", () => ({
  useSessionActions: () => ({ pending: ref(false), startSession: vi.fn(), endSession: vi.fn() }),
}));
vi.mock("@/composables/sessions/useSessionFacts", () => ({ useUnsortedCount: () => ({ data: ref(0) }) }));
vi.mock("@/composables/notes/useNotes", () => ({
  useSessionRecap: () => ({ data: ref(null) }),
}));
vi.mock("@/composables/calendar/useLocalToday", () => ({ useLocalToday: () => ref("2026-12-10") }));

import SessionsWidget from "./SessionsWidget.vue";

const row = (id: string, patch: Partial<CampaignSession> = {}) =>
  ({
    id, number: null, title: null, played_on: null, started_at: null, ended_at: null, scheduled_on: null,
    scheduled_time: null, duration_minutes: null, schedule_status: null, replaces_date: null, min_attendance: null,
    schedule_note: null, recap_note_id: null, ...patch,
  }) as CampaignSession;

const mountWidget = () =>
  mount(SessionsWidget, {
    global: {
      stubs: {
        DashboardWidget: { template: "<div><slot /></div>" },
        SessionQuickLine: true,
        SessionStartDialog: true,
        RouterLink: true,
      },
    },
  });
const startButton = (w: ReturnType<typeof mountWidget>) => w.findAll("button").find((b) => b.text().startsWith("Start"))?.text();

describe("SessionsWidget start label", () => {
  beforeEach(() => {
    rows.value = [row("p", { number: 6, played_on: "2026-12-03" })];
    cadence.value = null;
  });

  // Bug: the button offered "Start session 7" while the calendar's next evening was "The Heist".
  it("names the scheduled session the dialog will start", () => {
    rows.value = [...rows.value, row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" })];
    expect(startButton(mountWidget())).toBe("Start The Heist");
  });

  // Bug (#1437 review): a plan scheduled with the default Propose never named the button, so Start made a second
  // record beside it. Starting a proposed evening confirms it.
  it("names a proposed evening when it is the only plan", () => {
    rows.value = [...rows.value, row("maybe", { title: "The Heist", scheduled_on: "2026-12-12", schedule_status: "proposed" })];
    expect(startButton(mountWidget())).toBe("Start The Heist");
  });

  it("offers the next numbered session when nothing is planned", () => {
    expect(startButton(mountWidget())).toBe("Start session 7");
  });
});

describe("SessionsWidget running past the stale threshold", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

  // Bug: a session left running overnight read as any other, so the next week's session could not start and
  // nothing said why.
  it("says since when it has run, and offers to end it, once it is stale", () => {
    rows.value = [row("old", { number: 5, started_at: hoursAgo(30) })];
    const w = mountWidget();
    expect(w.get('[data-test="stale-session-notice"]').text()).toContain("Running since");
    expect(w.findAll("button").some((b) => b.text() === "End it")).toBe(true);
  });

  it("says nothing about a session within the threshold", () => {
    rows.value = [row("fresh", { number: 5, started_at: hoursAgo(2) })];
    expect(mountWidget().find('[data-test="stale-session-notice"]').exists()).toBe(false);
  });
});
