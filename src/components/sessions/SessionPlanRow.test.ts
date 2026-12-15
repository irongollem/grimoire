// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import SessionPlanRow from "./SessionPlanRow.vue";
import type { SessionPlanRow as PlanData } from "@/types/session.types";

vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({
    data: ref([
      { id: "m1", user_id: "bram", role: "player", display_name: "Bram" },
      { id: "m2", user_id: "ada", role: "player", display_name: "Ada" },
      { id: "m3", user_id: "dm", role: "dm", display_name: "DM" },
    ]),
  }),
}));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({
  useAllSessionAvailability: () => ({
    data: ref([
      { session_id: "s1", user_id: "bram", available: true },
      { session_id: "s1", user_id: "ada", available: false },
      { session_id: "other", user_id: "ada", available: true },
    ]),
  }),
  useSessionAbsences: () => ({ data: ref([]) }),
}));

function row(over: Partial<PlanData> = {}): PlanData {
  return {
    id: "s1",
    number: 12,
    title: "Into the Mere",
    played_on: null,
    started_at: null,
    ended_at: null,
    scheduled_on: "2026-12-17",
    scheduled_time: "19:30:00",
    duration_minutes: 240,
    schedule_status: "proposed",
    replaces_date: null,
    min_attendance: 2,
    schedule_note: null,
    ...over,
  };
}

function mountRow(session: PlanData, props: { canStart?: boolean } = {}) {
  return mount(SessionPlanRow, { props: { session, date: "2026-12-17", ...props }, global: { stubs: { RouterLink: true } } });
}

function button(w: ReturnType<typeof mountRow>, label: string) {
  const b = w.findAll("button").find((x) => x.text() === label);
  if (!b) throw new Error(`no button "${label}"`);
  return b;
}

describe("SessionPlanRow", () => {
  it("names the session, its day and time, and what its status is", () => {
    const text = mountRow(row()).text();
    expect(text).toContain("Session 12 · Into the Mere");
    expect(text).toContain("Proposed");
    expect(text).toContain("Thursday 17 December · 19:30 to 23:30");
  });

  it("falls back to 'No title' for a plan with neither number nor title, and to the number alone", () => {
    expect(mountRow(row({ number: null, title: null })).text()).toContain("No title");
    const numbered = mountRow(row({ title: null })).text();
    expect(numbered).toContain("Session 12");
    expect(numbered).not.toContain("No title");
  });

  it("counts yes answers among the players only, for this session only", () => {
    const w = mountRow(row());
    expect(w.text()).toContain("1/2");
    // Bram said yes, Ada no: their initials are in the row, and the other session's answer is not counted.
    expect(w.find('[title="Bram: Yes"]').exists()).toBe(true);
    expect(w.find('[title="Ada: No"]').exists()).toBe(true);
  });

  // Fails if Start is always rendered: the page decides which one row it belongs on.
  it("shows Start only when it is the evening Start would begin", () => {
    expect(mountRow(row({ schedule_status: "confirmed" })).findAll("button").some((b) => b.text() === "Start")).toBe(false);
    expect(button(mountRow(row({ schedule_status: "confirmed" }), { canStart: true }), "Start")).toBeTruthy();
  });

  it("offers Confirm on a proposed session only, and says so upward", async () => {
    const proposed = mountRow(row());
    await button(proposed, "Confirm").trigger("click");
    expect(proposed.emitted("confirm")).toHaveLength(1);
    expect(mountRow(row({ schedule_status: "confirmed" })).findAll("button").some((b) => b.text() === "Confirm")).toBe(false);
  });

  it("Cancel is an event for the page to confirm, not a write", async () => {
    const w = mountRow(row());
    await w.find('button[aria-label="Cancel this session"]').trigger("click");
    expect(w.emitted("cancel")).toHaveLength(1);
  });

  it("says where a moved evening moved from, and calls its cancel by that name", () => {
    const w = mountRow(row({ replaces_date: "2026-12-10" }));
    expect(w.text()).toContain("Moved from Thursday 10 December");
    expect(w.find('button[aria-label="Cancel this evening"]').exists()).toBe(true);
  });
});
