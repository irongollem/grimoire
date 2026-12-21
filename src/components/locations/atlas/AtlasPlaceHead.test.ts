// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

const m = vi.hoisted(() => ({
  play: vi.fn(),
  stop: vi.fn(),
  playing: null as unknown as { value: string | null },
  answered: true,
  quests: [] as { quest_id: string }[],
  push: vi.fn(),
  update: vi.fn(),
  staged: null as unknown,
  save: (_id: string | null, _url: string | null) => {},
}));
vi.mock("vue-router", () => ({
  useRoute: () => ({ query: { at: "town" } }),
  useRouter: () => ({ push: m.push }),
}));
vi.mock("@/composables/locations/useLocations", () => ({ useUpdateLocation: () => ({ mutate: m.update }) }));
vi.mock("@/composables/locations/usePlaceArt", () => ({
  usePlaceArt: (source: { save: (id: string | null, url: string | null) => void }) => {
    m.save = source.save;
    return {};
  },
}));
vi.mock("@/composables/locations/useSiteStructure", () => ({ useSiteStructure: () => ({ readiness: ref({}) }) }));
vi.mock("@/composables/quests/useBeatsStagedAt", () => ({
  useBeatsStagedAt: (ids: { value: string[] }) => {
    m.staged = ids;
    return { data: ref(m.quests) };
  },
}));
vi.mock("@/composables/locations/useAmbiencePlayback", () => ({
  useAmbiencePlayback: () => ({
    targetFor: (theme: string) => (m.answered ? { playlistId: theme } : null),
    isPlaying: (owner: string) => m.playing?.value === owner,
    play: (next: { themeOwnerId: string }) => {
      m.play(next);
      m.playing.value = next.themeOwnerId;
    },
    stop: () => {
      m.stop();
      m.playing.value = null;
    },
  }),
}));
vi.mock("@/stores/ui/locations", () => ({ useLocationsUiStore: () => ({ atlasDetailsWide: false, atlasDetailsOpen: true }) }));

import AtlasPlaceHead from "./AtlasPlaceHead.vue";

const place = (id: string, location_type: string, parent_id: string | null, extra: Partial<Location> = {}) =>
  ({ id, name: id, location_type, parent_id, tags: [], image_url: null, ...extra }) as Location;

const all = [
  place("march", "region", null),
  place("town", "town", "march", { tags: ["river"] }),
  place("keep", "dungeon", "town"),
  place("hall", "room", "keep"),
  place("cellar", "dungeon", "keep"),
];
const mountHead = (location: Location) =>
  shallowMount(AtlasPlaceHead, { props: { index: buildAtlasIndex(all), location, todayYear: 100 } });
const button = (w: ReturnType<typeof mountHead>, label: string) =>
  w.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label)!;

describe("AtlasPlaceHead (frame 03)", () => {
  it("climbs to an ancestor from the trail, which does not list the place itself", () => {
    const w = mountHead(all[1]!);
    expect(button(w, "town")).toBeUndefined();
    button(w, "march").vm.$emit("click");
    expect(w.emitted("select")).toEqual([["march"]]);
  });

  it("opens Details as a flag on the current selection", () => {
    button(mountHead(all[1]!), "Details").vm.$emit("click");
    expect(m.push).toHaveBeenCalledWith({ query: { at: "town", edit: "true" } });
  });

  // Bug: a quest staged in one of a site's rooms not counted, or a deeper level's counted as this place's.
  it("counts quests staged here and in its rooms, not on a level below", () => {
    mountHead(all[2]!);
    expect((m.staged as { value: string[] }).value).toEqual(["keep", "hall"]);
  });

  it("draws the readiness chips for a site only", () => {
    const meter = (l: Location) => mountHead(l).findComponent({ name: "SiteReadinessMeter" }).exists();
    expect(meter(all[2]!)).toBe(true);
    expect(meter(all[1]!)).toBe(false);
  });

  it("writes a new picture to the place's row", () => {
    mountHead(all[1]!);
    m.save("town", "https://cdn.example.invalid/a.webp");
    expect(m.update).toHaveBeenCalledWith({ id: "town", update: { image_url: "https://cdn.example.invalid/a.webp" } });
  });
});

describe("AtlasPlaceHead ambience", () => {
  const ambience = (w: ReturnType<typeof mountHead>) =>
    w.findAllComponents({ name: "AppButton" }).find((b) => /ambience/i.test(String(b.props("ariaLabel"))));
  const tavern = place("tavern", "tavern", null, { audio_theme: "tavern" } as Partial<Location>);
  const site = place("crypt", "dungeon", null, { audio_theme: "dungeon-wet" } as Partial<Location>);
  const room = place("stair", "room", "crypt");

  beforeEach(() => {
    vi.clearAllMocks();
    m.playing = ref(null);
    m.answered = true;
  });

  it("stays silent until asked, plays on the first press and stops on the second", async () => {
    const w = shallowMount(AtlasPlaceHead, { props: { index: buildAtlasIndex([tavern]), location: tavern, todayYear: 100 } });
    expect(m.play).not.toHaveBeenCalled();
    ambience(w)!.vm.$emit("click");
    await nextTick();
    expect(m.play).toHaveBeenCalledWith({ themeOwnerId: "tavern", theme: "tavern", label: "tavern" });
    expect(ambience(w)!.props("ariaLabel")).toBe("Stop ambience");
    ambience(w)!.vm.$emit("click");
    expect(m.stop).toHaveBeenCalledTimes(1);
  });

  // #868: a themeless room plays what the party would hear there.
  it("plays the nearest themed ancestor's theme, owned by the ancestor", () => {
    const w = shallowMount(AtlasPlaceHead, { props: { index: buildAtlasIndex([site, room]), location: room, todayYear: 100 } });
    ambience(w)!.vm.$emit("click");
    expect(m.play).toHaveBeenCalledWith({ themeOwnerId: "crypt", theme: "dungeon-wet", label: "stair" });
  });

  it("offers nothing for a silent place, nor for a theme the soundboard has no scene for", () => {
    const quiet = place("cell", "room", "crypt", { audio_theme: "silence" } as Partial<Location>);
    const mount = (l: Location) =>
      shallowMount(AtlasPlaceHead, { props: { index: buildAtlasIndex([site, l]), location: l, todayYear: 100 } });
    expect(ambience(mount(quiet))).toBeUndefined();
    m.answered = false;
    expect(ambience(mount(site))).toBeUndefined();
  });
});

describe("AtlasPlaceHead facts", () => {
  const mountOne = (location: Location, others: Location[] = []) =>
    shallowMount(AtlasPlaceHead, { props: { index: buildAtlasIndex([location, ...others]), location, todayYear: 1000 } });

  beforeEach(() => {
    m.quests = [];
  });

  it("counts the quests staged here once each, and says nothing at zero", () => {
    const p = place("p", "town", null);
    expect(mountOne(p).text()).not.toContain("staged here");
    m.quests = [{ quest_id: "q1" }, { quest_id: "q1" }];
    expect(mountOne(p).text()).toContain("1 quest staged here");
    m.quests = [{ quest_id: "q1" }, { quest_id: "q2" }];
    expect(mountOne(p).text()).toContain("2 quests staged here");
  });

  it("names the era only when the place is out of it", () => {
    expect(mountOne(place("p", "town", null, { era_start: 900, era_end: 1100 })).text()).not.toContain("900");
    expect(mountOne(place("p", "town", null, { era_start: 100, era_end: 200 })).text()).toContain("100–200");
  });

  it("says how many levels a site stacks, from the site itself and not from a floor", () => {
    const top = place("top", "dungeon", null);
    const low = place("low", "dungeon", "top", { is_level: true });
    expect(mountOne(top, [low]).text()).toContain("2 levels");
    expect(mountOne(low, [top]).text()).not.toContain("levels");
  });
});
