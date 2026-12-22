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
  fightAt: null as unknown,
  fight: null as { id: string; name: string } | null,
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
vi.mock("@/composables/quests/useBeatsStagedAt", () => ({
  useBeatsStagedAt: (ids: { value: string[] }) => {
    m.staged = ids;
    return { data: ref(m.quests) };
  },
}));
vi.mock("@/composables/locations/useRoomFight", () => ({
  useRoomFight: (id: () => string | null) => {
    m.fightAt = id;
    return { stagedFight: { value: m.fight }, setupFightId: ref<string | null>(null) };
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
// The head's arrangement is part of the head; only what sits in it is stubbed.
const shallowHead = (props: InstanceType<typeof AtlasPlaceHead>["$props"]) =>
  shallowMount(AtlasPlaceHead, { props, global: { stubs: { AtlasPlaceHeadLayout: false } } });
const mountHead = (location: Location) => shallowHead({ index: buildAtlasIndex(all), location, todayYear: 100 });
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
    const w = shallowHead({ index: buildAtlasIndex([tavern]), location: tavern, todayYear: 100 });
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
    const w = shallowHead({ index: buildAtlasIndex([site, room]), location: room, todayYear: 100 });
    ambience(w)!.vm.$emit("click");
    expect(m.play).toHaveBeenCalledWith({ themeOwnerId: "crypt", theme: "dungeon-wet", label: "stair" });
  });

  it("offers nothing for a silent place, nor for a theme the soundboard has no scene for", () => {
    const quiet = place("cell", "room", "crypt", { audio_theme: "silence" } as Partial<Location>);
    const mount = (l: Location) =>
      shallowHead({ index: buildAtlasIndex([site, l]), location: l, todayYear: 100 });
    expect(ambience(mount(quiet))).toBeUndefined();
    m.answered = false;
    expect(ambience(mount(site))).toBeUndefined();
  });
});

describe("AtlasPlaceHead facts", () => {
  const mountOne = (location: Location, others: Location[] = []) =>
    shallowHead({ index: buildAtlasIndex([location, ...others]), location, todayYear: 1000 });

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

  it("says how many levels a site stacks, from the site itself and not from a floor", () => {
    const top = place("top", "dungeon", null);
    const low = place("low", "dungeon", "top", { is_level: true });
    expect(mountOne(top, [low]).text()).toContain("2 levels");
    expect(mountOne(low, [top]).text()).not.toContain("levels");
  });
});

describe("AtlasPlaceHead on a phone (frames 17 and 18)", () => {
  const mountCompact = (location: Location) =>
    shallowHead({ index: buildAtlasIndex(all), location, todayYear: 100, compact: true });
  const subtitle = (w: ReturnType<typeof mountCompact>) => w.findComponent({ name: "AtlasPlaceSubtitle" });

  beforeEach(() => {
    vi.clearAllMocks();
    m.quests = [];
    m.playing = ref(null);
    m.answered = true;
    m.fight = null;
  });

  // Bug: the compact head dropping Details, so a phone could not open the writing screen.
  it("opens Details from the pencil, which is icon-only", () => {
    const w = mountCompact(all[1]!);
    const pencil = w.findAllComponents({ name: "AppButton" }).find((b) => b.props("ariaLabel") === "Details")!;
    expect(pencil.props("label")).toBeUndefined();
    pencil.vm.$emit("click");
    expect(m.push).toHaveBeenCalledWith({ query: { at: "town", edit: "true" } });
  });

  // Bug: the staged-quest count dropped from the line when the chip row was folded into it.
  it("hands the subtitle the staged quests and the levels a site stacks", () => {
    m.quests = [{ quest_id: "q1" }, { quest_id: "q2" }];
    const top = place("top", "dungeon", null);
    const low = place("low", "dungeon", "top", { is_level: true });
    const w = shallowHead({ index: buildAtlasIndex([top, low]), location: top, todayYear: 100, compact: true });
    expect(subtitle(w).props("questCount")).toBe(2);
    expect(subtitle(w).props("levels")).toBe(2);
  });

  // Bug: the phone head going silent about ambience, which the desk head offers.
  it("keeps the ambience button", () => {
    m.answered = true;
    const tavern = place("tavern", "tavern", null, { audio_theme: "tavern" } as Partial<Location>);
    const w = shallowHead({ index: buildAtlasIndex([tavern]), location: tavern, todayYear: 100, compact: true });
    expect(w.findAllComponents({ name: "AppButton" }).some((b) => b.props("ariaLabel") === "Play ambience")).toBe(true);
  });

  // Frame 28: a room with a fight staged leads with Fight here; a place with none shows no such button.
  it("shows Fight here for a room with a staged fight, asking only about a room", () => {
    m.fight = { id: "e1", name: "Drowned guards" };
    const w = mountCompact(all[3]!);
    const fight = w.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === "Fight here")!;
    expect(fight.props("variant")).toBe("live");
    expect((m.fightAt as () => string | null)()).toBe("hall");
    expect(w.findComponent({ name: "FightSetupDialog" }).props("encounterId")).toBeNull();
    fight.vm.$emit("click");
    return nextTick().then(() => expect(w.findComponent({ name: "FightSetupDialog" }).props("encounterId")).toBe("e1"));
  });

  it("asks no fight of a place that is not a room, and shows no button without one", () => {
    mountCompact(all[1]!);
    expect((m.fightAt as () => string | null)()).toBeNull();
    m.fight = null;
    const w = mountCompact(all[3]!);
    expect(w.findAllComponents({ name: "AppButton" }).some((b) => b.props("label") === "Fight here")).toBe(false);
  });

  it("has no trail or widen button: those are the desk card's", () => {
    const w = mountCompact(all[1]!);
    expect(w.find("nav").exists()).toBe(false);
    expect(w.findAllComponents({ name: "AppButton" }).some((b) => /card|details/i.test(String(b.props("ariaLabel"))) && b.props("ariaLabel") !== "Details")).toBe(false);
  });

  it("selecting the parent in the subtitle climbs to it", () => {
    const w = mountCompact(all[1]!);
    subtitle(w).vm.$emit("select", "march");
    expect(w.emitted("select")).toEqual([["march"]]);
  });
});
