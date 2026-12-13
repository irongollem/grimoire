// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import SessionsUpcoming from "./SessionsUpcoming.vue";
import SessionPlanRow from "./SessionPlanRow.vue";
import RegularEveningRow from "./schedule/RegularEveningRow.vue";
import { NO_PLAN } from "@/test/sessionPlan";
import type { SessionCadence } from "@/types/scheduling.types";
import type { CampaignSession } from "@/types/session.types";

const m = vi.hoisted(() => ({
  schedule: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  played: vi.fn(),
  skip: vi.fn(),
  confirm: vi.fn(),
  announce: vi.fn(),
  notify: vi.fn(),
  start: vi.fn(),
  calls: [] as string[],
}));
const state = vi.hoisted(() => ({ rows: [] as unknown[], cadence: null as unknown, absences: [] as unknown[], running: null as { id: string } | null }));

vi.mock("@/composables/sessions/useCampaignSessions", async () => {
  const { ref: r } = await import("vue");
  const mut = (fn: ReturnType<typeof vi.fn>) => () => ({ mutateAsync: fn, isPending: r(false) });
  return {
    useAllCampaignSessions: () => ({ data: r(state.rows), isLoading: r(false), error: r(null) }),
    useScheduleSession: mut(m.schedule),
    useUpdateCampaignSession: mut(m.update),
    useDeleteCampaignSession: mut(m.remove),
    useMarkSessionPlayed: mut(m.played),
  };
});
vi.mock("@/composables/sessions/useSessionSchedule", async () => {
  const { ref: r } = await import("vue");
  return {
    SESSION_AVAILABILITY_KEY: "session_availability",
    useSessionCadence: () => ({ data: r(state.cadence), isLoading: r(false) }),
    useSessionAbsences: () => ({ data: r(state.absences) }),
    useAllSessionAvailability: () => ({ data: r([]) }),
    useSetEveningSkipped: () => ({ mutateAsync: m.skip, isPending: r(false) }),
  };
});
vi.mock("@/composables/sessions/useSessionActions", async () => {
  const { ref: r } = await import("vue");
  return {
    useSessionActions: () => ({
      pending: r(false),
      startSession: m.start,
      session: r(state.running),
      isRunning: r(state.running !== null),
    }),
  };
});
vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({
    data: ref([
      { id: "m1", user_id: "bram", role: "player", display_name: "Bram" },
      { id: "m2", user_id: "ada", role: "player", display_name: "Ada" },
    ]),
  }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/campaign/useCampaignBroadcast", () => ({ sendCampaignAnnouncement: m.announce }));
vi.mock("@/composables/campaign/useEmailNotify", () => ({ notifySessionScheduled: m.notify }));
// 2026-11-16 is a Monday, so the next Thursday is the 19th.
vi.mock("@/composables/calendar/useLocalToday", async () => {
  const { ref: r } = await import("vue");
  return { useLocalToday: () => r("2026-11-16") };
});
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: m.confirm }) }));

const cadence: SessionCadence = {
  id: "cad1",
  campaign_id: "c1",
  user_id: "u1",
  repeat: "weekly",
  every_weeks: 1,
  weekday: 4,
  week_of_month: null,
  start_time: "19:30:00",
  duration_minutes: 240,
  title: "Game night",
  starts_on: "2026-09-03",
  ends_on: null,
  skipped_dates: [],
  created_at: "",
  updated_at: "",
};

function plan(over: Partial<CampaignSession>): CampaignSession {
  return {
    id: "p1",
    campaign_id: "c1",
    user_id: "u1",
    number: null,
    title: "Extra",
    played_on: null,
    started_at: null,
    ended_at: null,
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-01T10:00:00Z",
    ...NO_PLAN,
    scheduled_on: "2026-11-21",
    scheduled_time: "19:00:00",
    duration_minutes: 240,
    schedule_status: "confirmed",
    min_attendance: 1,
    ...over,
  };
}

function mountUpcoming() {
  return mount(SessionsUpcoming, {
    global: { stubs: { RouterLink: true, SessionStartDialog: true, VueDatePicker: true, ListSkeleton: true } },
  });
}

function button(w: ReturnType<typeof mountUpcoming>, label: string) {
  const b = w.findAll("button").find((x) => x.text().includes(label));
  if (!b) throw new Error(`no button "${label}"`);
  return b;
}

beforeEach(() => {
  for (const f of [m.schedule, m.update, m.remove, m.played, m.skip, m.confirm, m.announce, m.notify, m.start]) f.mockReset();
  m.calls.length = 0;
  m.skip.mockImplementation(async () => void m.calls.push("skip"));
  m.remove.mockImplementation(async () => void m.calls.push("remove"));
  m.schedule.mockImplementation(async (p: { title?: string }) => ({ id: "new1", title: p.title ?? null }));
  m.update.mockImplementation(async ({ id }: { id: string }) => ({ id, title: "Moved" }));
  state.rows = [];
  state.cadence = cadence;
  state.absences = [];
  state.running = null;
});

describe("Start on the timeline", () => {
  // Bug (#1437 review): only the default evening had Start, so a DM who wanted Saturday's plan, or a proposed one,
  // had no way to start it as that record.
  it("is offered on every plan row, proposed ones too, but not on a regular evening days away", () => {
    state.rows = [
      plan({ id: "wed", scheduled_on: "2026-11-18", title: "Wednesday" }),
      plan({ id: "sat", scheduled_on: "2026-11-21", title: "Saturday", schedule_status: "proposed" }),
    ];
    const w = mountUpcoming();
    expect(w.findAllComponents(SessionPlanRow).map((r) => [r.props("session").id, r.props("canStart")])).toEqual([
      ["wed", true],
      ["sat", true],
    ]);
    expect(w.findAllComponents(RegularEveningRow).every((r) => r.props("canStart") === false)).toBe(true);
  });

  // Bug (#1437 review): a row's Start opened the dialog on the default, not on the row it was pressed on.
  it("opens the dialog on the row whose Start was pressed", async () => {
    state.rows = [plan({ id: "wed", scheduled_on: "2026-11-18" }), plan({ id: "sat", scheduled_on: "2026-11-21" })];
    const w = mountUpcoming();
    w.findAllComponents(SessionPlanRow)[1].vm.$emit("start");
    await flushPromises();
    const dialog = w.findComponent({ name: "SessionStartDialog" });
    expect(dialog.props("open")).toBe(true);
    expect(dialog.props("preselect")).toBe("sat");
  });
});

describe("Start while a session is running", () => {
  // Bug (#1437): Start on a second row opened the dialog and the server answered with the session already running,
  // so nothing seemed to happen. While one runs, upcoming rows offer neither Start nor a way "into" the running one
  // (that is the Now card's job), and keep their own actions.
  it("renders no start or continue control on any upcoming row", () => {
    state.running = { id: "live1" };
    state.rows = [plan({ id: "wed", scheduled_on: "2026-11-18" }), plan({ id: "sat", scheduled_on: "2026-11-21" })];
    const w = mountUpcoming();
    expect(w.findAllComponents(SessionPlanRow)).toHaveLength(2);
    const labels = w.findAll("button, a").map((b) => b.text());
    expect(labels.some((t) => t === "Start" || t.includes("Continue"))).toBe(false);
    expect(w.findAllComponents(SessionPlanRow).every((r) => r.props("canStart") === false)).toBe(true);
    expect(w.findAllComponents(RegularEveningRow).every((r) => r.props("canStart") === false)).toBe(true);
  });

  it("starts as before when nothing runs", () => {
    state.rows = [plan({ id: "wed", scheduled_on: "2026-11-18" })];
    const w = mountUpcoming();
    expect(w.findAllComponents(SessionPlanRow)[0].props("canStart")).toBe(true);
  });
});

describe("cancelling a planned session", () => {
  // Fails if the evening a moved session replaced is not skipped: deleting the row alone would bring it back as a regular evening.
  it("cancelling one that stands in for a regular evening deletes the row, then skips that evening", async () => {
    state.rows = [plan({ id: "moved", schedule_status: "proposed", scheduled_on: "2026-11-20", replaces_date: "2026-11-19" })];
    m.confirm.mockResolvedValue(true);
    const w = mountUpcoming();
    w.findComponent(SessionPlanRow).vm.$emit("cancel");
    await flushPromises();
    expect(m.skip).toHaveBeenCalledWith({ cadence, date: "2026-11-19", skipped: true });
    expect(m.remove).toHaveBeenCalledWith("moved");
    expect(m.calls).toEqual(["remove", "skip"]);
  });

  // Bug (#1437 review): the skip ran first, so a refused delete left the session standing and its evening skipped.
  it("a refused delete skips nothing", async () => {
    state.rows = [plan({ id: "moved", scheduled_on: "2026-11-20", replaces_date: "2026-11-19" })];
    m.confirm.mockResolvedValue(true);
    m.remove.mockRejectedValue(new Error("That session could not be removed."));
    mountUpcoming().findComponent(SessionPlanRow).vm.$emit("cancel");
    await flushPromises();
    expect(m.skip).not.toHaveBeenCalled();
  });

  it("a one-off is only deleted", async () => {
    state.rows = [plan({ id: "extra" })];
    m.confirm.mockResolvedValue(true);
    mountUpcoming().findComponent(SessionPlanRow).vm.$emit("cancel");
    await flushPromises();
    expect(m.remove).toHaveBeenCalledWith("extra");
    expect(m.skip).not.toHaveBeenCalled();
  });

  it("a declined confirm changes nothing", async () => {
    state.rows = [plan({ id: "moved", scheduled_on: "2026-11-20", replaces_date: "2026-11-19" })];
    m.confirm.mockResolvedValue(false);
    mountUpcoming().findComponent(SessionPlanRow).vm.$emit("cancel");
    await flushPromises();
    expect(m.skip).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("Confirm on a proposed session confirms it", async () => {
    state.rows = [plan({ id: "maybe", schedule_status: "proposed" })];
    mountUpcoming().findComponent(SessionPlanRow).vm.$emit("confirm");
    await flushPromises();
    expect(m.update).toHaveBeenCalledWith({ id: "maybe", update: { schedule_status: "confirmed" } });
  });
});

describe("regular evenings", () => {
  it("lists them with who cannot make it", () => {
    state.absences = [{ user_id: "bram", absent_on: "2026-11-19" }];
    const rows = mountUpcoming().findAllComponents(RegularEveningRow);
    expect(rows[0].text()).toContain("Bram can't make it");
    expect(rows[1].text()).not.toContain("Bram");
  });

  // Fails if cancelling writes a row instead of the rhythm's skipped date, or announces without asking first.
  it("cancelling one adds its date to the skipped dates and tells the table", async () => {
    m.confirm.mockResolvedValue(true);
    mountUpcoming().findAllComponents(RegularEveningRow)[0].vm.$emit("cancel");
    await flushPromises();
    expect(m.skip).toHaveBeenCalledWith({ cadence, date: "2026-11-19", skipped: true });
    expect(m.announce).toHaveBeenCalledWith("c1", expect.stringContaining("No session on"));
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("a declined confirm cancels nothing", async () => {
    m.confirm.mockResolvedValue(false);
    mountUpcoming().findAllComponents(RegularEveningRow)[0].vm.$emit("cancel");
    await flushPromises();
    expect(m.skip).not.toHaveBeenCalled();
    expect(m.announce).not.toHaveBeenCalled();
  });

  it("a skipped evening shows muted with Restore, and Restore removes the skip", async () => {
    state.cadence = { ...cadence, skipped_dates: ["2026-11-19"] };
    const w = mountUpcoming();
    expect(w.text()).toContain("Thursday 19 November");
    expect(w.text()).toContain("skipped");
    expect(w.findAllComponents(RegularEveningRow)[0].text()).toContain("Thursday 26 November");
    await button(w, "Restore").trigger("click");
    await flushPromises();
    expect(m.skip).toHaveBeenCalledWith({ cadence: state.cadence, date: "2026-11-19", skipped: false });
  });

  it("moving plans the new day as proposed, replacing the regular evening, and emails the table", async () => {
    mountUpcoming().findAllComponents(RegularEveningRow)[0].vm.$emit("move", new Date(2026, 10, 20, 18, 0));
    await flushPromises();
    expect(m.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ schedule_status: "proposed", replaces_date: "2026-11-19", scheduled_on: "2026-11-20", scheduled_time: "18:00" }),
    );
    expect(m.notify).toHaveBeenCalledWith("new1");
    expect(m.announce).toHaveBeenCalledTimes(1);
  });

  // Fails if a renamed evening gets a second row: one evening may have only one deviation row.
  it("moving a renamed evening moves its own row", async () => {
    state.rows = [plan({ id: "r", title: "The Heist", schedule_status: "regular", scheduled_on: "2026-11-19", replaces_date: "2026-11-19" })];
    mountUpcoming().findAllComponents(RegularEveningRow)[0].vm.$emit("move", new Date(2026, 10, 20, 20, 0));
    await flushPromises();
    expect(m.schedule).not.toHaveBeenCalled();
    expect(m.update).toHaveBeenCalledWith({ id: "r", update: { schedule_status: "proposed", scheduled_on: "2026-11-20", scheduled_time: "20:00" } });
  });

  it("naming one evening writes a quiet 'regular' row on its own date", async () => {
    mountUpcoming().findAllComponents(RegularEveningRow)[0].vm.$emit("rename", "The Heist");
    await flushPromises();
    expect(m.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ title: "The Heist", schedule_status: "regular", scheduled_on: "2026-11-19", replaces_date: "2026-11-19" }),
    );
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.announce).not.toHaveBeenCalled();
  });
});

describe("Did these happen?", () => {
  beforeEach(() => {
    state.rows = [plan({ id: "gone", title: "Missed one", scheduled_on: "2026-11-10" })];
  });

  it("is absent when nothing was missed", () => {
    state.rows = [plan({ id: "later" })];
    expect(mountUpcoming().text()).not.toContain("Did these happen?");
  });

  // Fails if the strip marks the wrong day played (today's, not the plan's).
  it("We played it marks the planned evening played on its own day", async () => {
    const w = mountUpcoming();
    expect(w.text()).toContain("Did these happen?");
    expect(w.text()).toContain("Missed one");
    await button(w, "We played it").trigger("click");
    await flushPromises();
    expect(m.played).toHaveBeenCalledWith({ id: "gone", scheduled_on: "2026-11-10" });
  });

  it("Remove deletes it only after the DM confirms", async () => {
    m.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const w = mountUpcoming();
    await button(w, "Remove").trigger("click");
    await flushPromises();
    expect(m.remove).not.toHaveBeenCalled();
    await button(w, "Remove").trigger("click");
    await flushPromises();
    expect(m.remove).toHaveBeenCalledWith("gone");
  });
});

describe("an empty schedule", () => {
  it("offers to schedule a session and to set a rhythm", async () => {
    state.cadence = null;
    const w = mountUpcoming();
    expect(w.text()).toContain("Nothing is scheduled");
    await button(w, "Schedule a session").trigger("click");
    expect(w.emitted("schedule")).toHaveLength(1);
    expect(w.findAllComponents({ name: "AppButton" }).some((b) => b.props("to") === "/sessions/rhythm")).toBe(true);
  });
});
