import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ calendarId: null as string | null, events: [] as { id: string }[] | undefined }));

vi.mock("@/stores/calendar", async () => {
  const { getCalendarAdapter } = await import("@/settings/index");
  return {
    useCalendarStore: () => ({
      get adapter() { return getCalendarAdapter(state.calendarId); },
      currentYear: 1492,
      currentMonth: 1,
      view: "month",
    }),
  };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ todayYear: 1, todayMonth: 1, todayDay: 1 }) }));
vi.mock("@/composables/calendar/useCalendarEvents", () => ({
  usePlayerCalendarEventsRange: () => ({ data: ref(state.events), isLoading: ref(false) }),
}));

const { default: PlayerCalendarView } = await import("./PlayerCalendarView.vue");

function render() {
  return mount(PlayerCalendarView, { global: { stubs: { CalendarTimeline: true, CalendarGrid: true, LoadingSpinner: true, EmptyState: { props: ["title"], template: "<p>{{ title }}</p>" } } } });
}

describe("PlayerCalendarView", () => {
  beforeEach(() => {
    state.calendarId = null;
    state.events = [];
  });

  // #1437 y7: a campaign with no calendar showed players "Month 1 1, 1" here, in a format of its own.
  it("shows no in-game date until the DM chooses a calendar", () => {
    expect(render().text()).not.toContain("Current In-Game Date");
  });

  // The timeline and the grid drew the blank calendar's invented "Month 1 - Tenday 1, 1 AY" around a "Today" nobody set.
  it("shows an empty state instead of the blank calendar's months when nothing is shared", () => {
    const view = render();
    expect(view.text()).toContain("No calendar yet");
    expect(view.findComponent({ name: "CalendarGrid" }).exists()).toBe(false);
  });

  // A DM may keep events on the blank calendar; hiding them would hide what they shared.
  it("still shows events the DM shared on the blank calendar", () => {
    state.events = [{ id: "e1" }];
    const view = render();
    expect(view.text()).not.toContain("No calendar yet");
    expect(view.findComponent({ name: "CalendarGrid" }).exists()).toBe(true);
  });

  // The empty state flashed before shared events had arrived, because unread events counted as none.
  it("does not say there is no calendar before the events have been read", () => {
    state.events = undefined;
    expect(render().text()).not.toContain("No calendar yet");
  });

  it("shows the date in the shared format once a calendar is chosen", () => {
    state.calendarId = "faerun";
    expect(render().text()).toContain("1 Hammer 1 DR");
  });
});
