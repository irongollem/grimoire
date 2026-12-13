import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { Campaign } from "@/types/campaign.types";

const mocks = vi.hoisted(() => ({ update: vi.fn(), switchTo: vi.fn() }));
const row = { id: "c1", setting: "Greyhawk", calendar_id: "faerun", custom_calendar: null, current_year: 1495, current_month: 1, current_day: 5, climate: "temperate" };
vi.mock("@/composables/campaign/useCampaigns", () => ({
  useCampaignById: () => ({ data: ref(row) }),
  useUpdateCampaign: () => ({ mutateAsync: mocks.update }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1", activeCampaign: null, switchToCampaign: mocks.switchTo }) }));
vi.mock("@/stores/calendar", () => ({
  useCalendarStore: () => ({ adapter: { epochName: "DR", months: [{ num: 1, name: "Hammer", days: 30 }], formatDate: () => "5 Hammer" } }),
}));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), fromError: () => "Could not save" } }));

import WorldAndCalendarSection from "./WorldAndCalendarSection.vue";

const mountIt = () =>
  mount(WorldAndCalendarSection, {
    props: { campaign: row as unknown as Campaign },
    global: { stubs: { CalendarEditor: true, WorldPopulate: true, RouterLink: true } },
  });

describe("WorldAndCalendarSection", () => {
  beforeEach(() => {
    mocks.update.mockReset();
    mocks.update.mockResolvedValue({ id: "c1" });
  });

  // Bug: a new DM who picked the wrong world could not find where to change it once it left Settings.
  it("shows the world's name and the calendar picker, and leaves Canon's populate panel out", () => {
    const w = mountIt();
    expect((w.find("input[aria-label='The world']").element as HTMLInputElement).value).toBe("Greyhawk");
    expect(w.find("select[aria-label=Calendar]").exists()).toBe(true);
    expect(w.findComponent({ name: "WorldPopulate" }).exists()).toBe(false);
  });

  it("changing the world writes the setting column", async () => {
    const w = mountIt();
    const input = w.find("input[aria-label='The world']");
    await input.setValue("Eberron");
    await input.trigger("change");
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith({ id: "c1", update: { setting: "Eberron" } });
  });

  it("changing the calendar writes the calendar column", async () => {
    const w = mountIt();
    await w.find("select[aria-label=Calendar]").setValue("eberron");
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith({ id: "c1", update: { calendar_id: "eberron", custom_calendar: null } });
  });
});
