import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ calendarId: null as string | null }));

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
  usePlayerCalendarEventsRange: () => ({ data: ref([]), isLoading: ref(false) }),
}));

const { default: PlayerCalendarView } = await import("./PlayerCalendarView.vue");

function render() {
  return mount(PlayerCalendarView, { global: { stubs: { CalendarTimeline: true, CalendarGrid: true, LoadingSpinner: true } } });
}

describe("PlayerCalendarView", () => {
  beforeEach(() => {
    state.calendarId = null;
  });

  // #1437 y7: a campaign with no calendar showed players "Month 1 1, 1" here, in a format of its own.
  it("shows no in-game date until the DM chooses a calendar", () => {
    expect(render().text()).not.toContain("Current In-Game Date");
  });

  it("shows the date in the shared format once a calendar is chosen", () => {
    state.calendarId = "faerun";
    expect(render().text()).toContain("1 Hammer 1 DR");
  });
});
