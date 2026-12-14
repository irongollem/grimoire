import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VueDatePicker } from "@vuepic/vue-datepicker";
import SessionDetailsForm from "./SessionDetailsForm.vue";
import type { CampaignSession } from "@/types/session.types";
import { NO_PLAN } from "@/test/sessionPlan";

const mutateAsync = vi.fn<(arg: { id: string; update: Record<string, unknown> }) => Promise<void>>();

vi.mock("@/composables/sessions/useCampaignSessions", () => ({
  useUpdateCampaignSession: () => ({ mutateAsync }),
}));
vi.mock("@/components/sessions/SessionRsvpList.vue", () => ({
  default: { name: "SessionRsvpList", props: ["sessionId", "date"], template: '<div data-testid="rsvp" />' },
}));

function session(over: Partial<CampaignSession>): CampaignSession {
  return {
    id: "s1",
    campaign_id: "c1",
    user_id: "u1",
    number: 1,
    title: "Prisoners of Bryn Shander",
    played_on: "2026-04-25",
    started_at: null,
    ended_at: null,
    created_at: "2026-10-06T10:00:00Z",
    updated_at: "2026-10-06T10:00:00Z",
    ...NO_PLAN, ...over,
  };
}

function mountFor(row: CampaignSession) {
  return mount(SessionDetailsForm, {
    props: { session: row },
    global: { stubs: { VueDatePicker: true } },
  });
}

describe("SessionDetailsForm", () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    mutateAsync.mockResolvedValue();
  });

  it("lets the DM correct the day of a session logged by hand", async () => {
    const wrapper = mountFor(session({}));
    const picker = wrapper.findComponent(VueDatePicker);
    expect(picker.props("modelValue")).toBe("2026-04-25");

    // The picker emits the day as "YYYY-MM-DD" (its model-type).
    picker.vm.$emit("update:modelValue", "2026-02-06");
    await flushPromises();
    wrapper.unmount();
    await flushPromises();

    expect(mutateAsync).toHaveBeenCalledWith({
      id: "s1",
      update: { number: 1, title: "Prisoners of Bryn Shander", played_on: "2026-02-06" },
    });
  });

  it("dates a run session by its clock and never writes played_on for it", async () => {
    const wrapper = mountFor(
      session({ played_on: null, started_at: "2026-10-02T19:00:00Z", ended_at: "2026-10-02T22:30:00Z" }),
    );
    expect(wrapper.findComponent(VueDatePicker).exists()).toBe(false);
    expect(wrapper.text()).toContain("Played:");

    await wrapper.get("#session-title").setValue("The Wolves of Dougan's Hole");
    wrapper.unmount();
    await flushPromises();

    expect(mutateAsync).toHaveBeenCalledWith({
      id: "s1",
      update: { number: 1, title: "The Wolves of Dougan's Hole" },
    });
  });

  it("writes nothing when the DM opened the session and changed nothing", async () => {
    const wrapper = mountFor(session({}));
    wrapper.unmount();
    await flushPromises();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("saves a changed number, and a cleared title as null", async () => {
    const wrapper = mountFor(session({}));
    await wrapper.get("#session-number").setValue("4");
    await wrapper.get("#session-title").setValue("   ");
    wrapper.unmount();
    await flushPromises();
    expect(mutateAsync).toHaveBeenCalledWith({ id: "s1", update: { number: 4, title: null, played_on: "2026-04-25" } });
  });

  it("saves a change to the number alone", async () => {
    const wrapper = mountFor(session({}));
    await wrapper.get("#session-number").setValue("9");
    wrapper.unmount();
    await flushPromises();
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync.mock.calls[0][0].update.number).toBe(9);
  });

  it("never writes played_on for a session that was run, even one that carries a day", async () => {
    const wrapper = mountFor(session({ played_on: "2026-10-02", started_at: "2026-10-02T19:00:00Z" }));
    await wrapper.get("#session-title").setValue("Renamed");
    wrapper.unmount();
    await flushPromises();
    expect(mutateAsync.mock.calls[0][0].update).toEqual({ number: 1, title: "Renamed" });
  });

  it("no longer says what a session was scheduled as: the plan is the session", () => {
    expect(mountFor(session({})).text()).not.toContain("Scheduled as");
  });
});

describe("SessionDetailsForm on a planned session", () => {
  function planned(over: Partial<CampaignSession> = {}) {
    return session({
      played_on: null,
      title: "Into the Mere",
      scheduled_on: "2026-12-17",
      scheduled_time: "19:30:00",
      duration_minutes: 240,
      schedule_status: "proposed",
      min_attendance: 2,
      schedule_note: null,
      ...over,
    });
  }

  beforeEach(() => {
    mutateAsync.mockReset();
    mutateAsync.mockResolvedValue();
  });

  it("shows the plan fields and who is coming, not 'Played on' or 'Played:'", () => {
    const w = mountFor(planned());
    expect(w.find("#plan-hours").exists()).toBe(true);
    expect(w.find('[data-testid="rsvp"]').exists()).toBe(true);
    expect(w.find("#session-played-on").exists()).toBe(false);
    expect(w.text()).not.toContain("Played:");
  });

  // Fails if the plan edits are dropped from the autosave, or played_on is written for a plan (which would mark it played).
  it("autosaves a changed length, quorum and note into the plan columns, and never writes played_on", async () => {
    const w = mountFor(planned());
    await w.get("#plan-hours").setValue("3");
    await w.get("#plan-min").setValue("3");
    await w.get("#plan-note").setValue("Bring snacks");
    w.unmount();
    await flushPromises();
    const update = mutateAsync.mock.calls[0][0].update;
    expect(update).toMatchObject({
      number: 1,
      title: "Into the Mere",
      scheduled_on: "2026-12-17",
      scheduled_time: "19:30",
      duration_minutes: 180,
      schedule_status: "proposed",
      min_attendance: 3,
      schedule_note: "Bring snacks",
    });
    expect(update).not.toHaveProperty("played_on");
  });

  it("autosaves a re-picked day and time", async () => {
    const w = mountFor(planned());
    w.findComponent(VueDatePicker).vm.$emit("update:modelValue", new Date(2026, 11, 18, 20, 0));
    await flushPromises();
    w.unmount();
    await flushPromises();
    expect(mutateAsync.mock.calls[0][0].update).toMatchObject({ scheduled_on: "2026-12-18", scheduled_time: "20:00" });
  });

  it("writes nothing when the plan is opened and left alone", async () => {
    mountFor(planned()).unmount();
    await flushPromises();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  // Fails if a renamed regular evening can be moved from here: the rhythm owns its day, time and length.
  it("a renamed regular evening edits only its name and note, and has no RSVPs", async () => {
    const w = mountFor(planned({ schedule_status: "regular", replaces_date: "2026-12-17" }));
    expect(w.find("#plan-hours").exists()).toBe(false);
    expect(w.find('[data-testid="rsvp"]').exists()).toBe(false);
    await w.get("#plan-note").setValue("Costume night");
    w.unmount();
    await flushPromises();
    const update = mutateAsync.mock.calls[0][0].update;
    expect(update).toEqual({ number: 1, title: "Into the Mere", schedule_note: "Costume night" });
  });
});
