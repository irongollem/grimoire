// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { computed } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { gregorianAdapter } from "@/settings/gregorian.calendar";
import AskWeatherCard from "./AskWeatherCard.vue";

const state = vi.hoisted(() => ({
  source: null as null | { climate: string; sourceId: string | null; placeName: string | null; seed: string },
  today: null as null | { weather: unknown; climate: string; sourceId: string | null },
  forecast: [] as unknown[],
  isDM: false,
  pin: undefined as undefined | { kind: string },
  setToday: vi.fn(async () => {}),
  rerollToday: vi.fn(async () => {}),
  clearToday: vi.fn(async () => {}),
}));

vi.mock("@/composables/calendar/useTodayWeather", () => ({
  useWeatherSource: () => computed(() => state.source),
  useTodayWeather: () => computed(() => state.today),
  useWeatherForecast: () => computed(() => state.forecast),
  useWeatherHazards: () => computed(() => []),
}));
vi.mock("@/composables/calendar/useWeatherPins", () => ({
  useWeatherPins: () => ({ todayPin: computed(() => state.pin), pending: computed(() => false), setToday: state.setToday, rerollToday: state.rerollToday, clearToday: state.clearToday }),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: state.isDM }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ todayYear: 12, todayMonth: 3, todayDay: 10 }) }));
vi.mock("@/stores/calendar", () => ({ useCalendarStore: () => ({ adapter: gregorianAdapter }) }));

const global = { stubs: { RouterLink: true, CalendarSkyLine: true } };
const weather = { temperature: "mild", precipitation: "rain", wind: "calm", fog: false };
const live = () => {
  state.source = { climate: "temperate", sourceId: "p1", placeName: "Saltmere", seed: "c:p1" };
  state.today = { weather, climate: "temperate", sourceId: "p1" };
};
const press = (w: ReturnType<typeof mount>, label: string) => w.findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("AskWeatherCard", () => {
  beforeEach(() => {
    state.source = null;
    state.today = null;
    state.forecast = [];
    state.isDM = false;
    state.pin = undefined;
    vi.clearAllMocks();
  });

  // Bug caught: a card with no calendar drawing an empty frame instead of saying why.
  it("says so in one line with no campaign, and underground", () => {
    expect(mount(AskWeatherCard, { global }).get('[data-testid="ask-weather-empty"]').text()).toBe("No campaign selected.");
    state.source = { climate: "underground", sourceId: "p1", placeName: "Deepdark", seed: "c:p1" };
    expect(mount(AskWeatherCard, { global }).get('[data-testid="ask-weather-empty"]').text()).toBe("No sky underground.");
  });

  // Bug caught: the place, climate, today's sky or the outlook missing from the card the widget draws.
  it("names the place and climate, today and the next days", () => {
    live();
    state.forecast = [{ date: { year: 12, month: 3, day: 11 }, weather }];
    const text = mount(AskWeatherCard, { global }).text();
    expect(text).toContain("Saltmere · Temperate");
    expect(text).toContain("Mild, rain, calm");
    expect(text).toContain("Tomorrow");
  });

  // Bug caught: a player (or a mere open) offered or running a write on the party's sky.
  it("offers a player no change, and writes nothing when it opens", () => {
    live();
    const w = mount(AskWeatherCard, { global });
    expect(w.find('[data-testid="ask-weather-change"]').exists()).toBe(false);
    expect(w.text()).not.toContain("Reroll");
    expect(state.setToday).not.toHaveBeenCalled();
    expect(state.rerollToday).not.toHaveBeenCalled();
    expect(state.clearToday).not.toHaveBeenCalled();
    state.isDM = true;
    mount(AskWeatherCard, { global });
    expect(state.rerollToday).not.toHaveBeenCalled();
  });

  // Bug caught: the DM's Set / Reroll / Clear not reaching the pins, or Clear drawn with no pin to clear.
  it("gives the DM Set, Reroll and, only with a pin, Back to the pattern", async () => {
    live();
    state.isDM = true;
    const w = mount(AskWeatherCard, { global });
    await w.get('[data-testid="ask-weather-change"]').trigger("click");
    expect(w.text()).not.toContain("Back to the pattern");
    await press(w, "Set for today");
    expect(state.setToday).toHaveBeenCalledWith(weather);
    await press(w, "Reroll from today");
    expect(state.rerollToday).toHaveBeenCalledOnce();

    state.pin = { kind: "set" };
    const pinned = mount(AskWeatherCard, { global });
    await pinned.get('[data-testid="ask-weather-change"]').trigger("click");
    await press(pinned, "Back to the pattern");
    expect(state.clearToday).toHaveBeenCalledOnce();
  });
});
