import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import type { SessionCadence } from "@/types/scheduling.types";
import type { CampaignSession } from "@/types/session.types";

const rows = ref<CampaignSession[]>([]);
const cadence = ref<SessionCadence | null>(null);

vi.mock("@/composables/sessions/useCampaignSessions", () => ({
  useAllCampaignSessions: () => ({ data: rows }),
  useCampaignSessions: () => ({ data: rows }),
}));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({ useSessionCadence: () => ({ data: cadence }) }));
vi.mock("@/composables/calendar/useLocalToday", () => ({ useLocalToday: () => ref("2026-12-10") }));

import SessionStartDialog from "./SessionStartDialog.vue";

const row = (id: string, patch: Partial<CampaignSession> = {}) =>
  ({
    id, number: null, title: null, played_on: null, started_at: null, ended_at: null, scheduled_on: null,
    scheduled_time: null, duration_minutes: null, schedule_status: null, replaces_date: null, min_attendance: null,
    schedule_note: null, ...patch,
  }) as CampaignSession;
const played = (id: string, number: number) => row(id, { number, played_on: "2026-12-03" });

const AppModal = { template: "<div><slot /></div>" };
const mountDialog = (props: { preselect?: string } = {}) =>
  mount(SessionStartDialog, { props: { open: true, ...props }, global: { stubs: { AppModal, ModalHeader: true } } });
const start = (w: ReturnType<typeof mountDialog>) => w.findAll("button").filter((b) => b.text().startsWith("Start")).at(-1)!.trigger("click");

describe("SessionStartDialog", () => {
  beforeEach(() => {
    rows.value = [played("p", 6)];
    cadence.value = null;
  });

  // Bug: Start session ignored the calendar and filed a fresh "Session 7", leaving the scheduled row as a ghost.
  it("preselects the scheduled session, prefills its title and number, and starts that row", async () => {
    rows.value = [played("p", 6), row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" })];
    const w = mountDialog();
    expect((w.get("#session-start-title").element as HTMLInputElement).value).toBe("The Heist");
    expect((w.get("#session-start-number").element as HTMLInputElement).value).toBe("7");
    await start(w);
    expect(w.emitted("confirm")![0][0]).toEqual({ number: 7, title: "The Heist", sessionId: "heist" });
  });

  // The pre-filled number and title must say where they came from (#1437), and not claim "today's" for another day.
  it.each([
    ["2026-12-10", "confirmed", "From today's scheduled session."],
    ["2026-12-12", "confirmed", "From the session scheduled for Saturday 12 December."],
    ["2026-12-10", "proposed", "From the session proposed for Thursday 10 December."],
  ] as const)("says the fields came from the plan of %s (%s), until a new session is picked", async (on, status, caption) => {
    rows.value = [played("p", 6), row("heist", { number: 7, title: "The Heist", scheduled_on: on, schedule_status: status })];
    const w = mountDialog();
    expect(w.text()).toContain(caption);
    await w.get("#session-start-which").setValue("new");
    expect(w.text()).not.toContain("From ");
  });

  // Bug: an edited title silently unlinking the run from the plan (the old title-equality rule).
  it("keeps the link when the title is edited", async () => {
    rows.value = [row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" })];
    const w = mountDialog();
    await w.get("#session-start-title").setValue("The Big Heist");
    await start(w);
    expect(w.emitted("confirm")![0][0]).toMatchObject({ title: "The Big Heist", sessionId: "heist" });
  });

  // Bug: a regular evening with no row starting as a fresh session instead of being recorded as that evening.
  it("starts a computed regular evening with its date", async () => {
    cadence.value = {
      repeat: "weekly", every_weeks: 1, weekday: 4, week_of_month: null, starts_on: "2026-11-16", ends_on: null,
      start_time: "19:30:00", duration_minutes: 240, title: "Session", skipped_dates: [],
      id: "cadence", campaign_id: "c1", user_id: "u1", created_at: "", updated_at: "",
    } as SessionCadence;
    const w = mountDialog();
    await start(w);
    expect(w.emitted("confirm")![0][0]).toEqual({ number: 7, title: null, cadenceDate: "2026-12-10" });
  });

  // Bug: "A new session" still carrying the schedule's row id or title.
  it("sends neither id nor date for a new session, numbered max + 1 with a blank title", async () => {
    rows.value = [played("p", 6), row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" })];
    const w = mountDialog();
    await w.get("#session-start-which").setValue("new");
    expect((w.get("#session-start-title").element as HTMLInputElement).value).toBe("");
    await start(w);
    expect(w.emitted("confirm")![0][0]).toEqual({ number: 8, title: null });
  });

  // Bug (#1437 review): a plan row's own Start opened on whatever the default was, not on the row it sat on.
  it("opens on the row whose Start was pressed", async () => {
    rows.value = [
      played("p", 6),
      row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" }),
      row("market", { number: 8, title: "Market day", scheduled_on: "2026-12-12", schedule_status: "proposed" }),
    ];
    const w = mountDialog({ preselect: "market" });
    expect((w.get("#session-start-title").element as HTMLInputElement).value).toBe("Market day");
    await start(w);
    expect(w.emitted("confirm")![0][0]).toEqual({ number: 8, title: "Market day", sessionId: "market" });
  });

  // Bug (#1437 review): rows arriving while the dialog was open re-applied the default over the DM's typing.
  it("keeps an edit made mid-open when the default changes under it", async () => {
    rows.value = [played("p", 6)];
    const w = mountDialog();
    await w.get("#session-start-title").setValue("Into the Mire");
    rows.value = [played("p", 6), row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" })];
    await w.vm.$nextTick();
    expect((w.get("#session-start-title").element as HTMLInputElement).value).toBe("Into the Mire");
  });

  // The positive side of the same guard: an untouched dialog does follow rows that arrive late.
  it("follows a late default while nothing was touched", async () => {
    rows.value = [played("p", 6)];
    const w = mountDialog();
    rows.value = [played("p", 6), row("heist", { number: 7, title: "The Heist", scheduled_on: "2026-12-10", schedule_status: "confirmed" })];
    await w.vm.$nextTick();
    expect((w.get("#session-start-title").element as HTMLInputElement).value).toBe("The Heist");
  });
});
