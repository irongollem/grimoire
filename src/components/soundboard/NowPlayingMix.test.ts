import { mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { MixRow } from "@/composables/soundboard/useNowPlayingMix";

const stopAll = vi.fn();
const rows = ref<MixRow[]>([]);
vi.mock("@/composables/soundboard/useNowPlayingMix", () => ({
  useNowPlayingMix: () => ({
    rows,
    isSilent: computed(() => rows.value.length === 0),
    canSaveScene: computed(() => true),
    saveAsScene: vi.fn(),
    fadeAll: vi.fn(),
    stopAll,
  }),
}));

import NowPlayingMix from "./NowPlayingMix.vue";

const scene: MixRow = {
  key: "scene:sc", kind: "scene", name: "Docks", meta: "Scene", hue: "scene", volume: 1, effect: "none", canSetEffect: true,
  setVolume: vi.fn(), setEffect: vi.fn(), stop: vi.fn(), keep: null,
  layers: [{ soundId: "s3", name: "Gulls", meta: "Fires every 20–40 s", level: 1, random: true, setLevel: vi.fn(), fire: vi.fn() }],
};

describe("NowPlayingMix", () => {
  it("compact drops the layer rows and the selects the phone has no room for", () => {
    rows.value = [scene];
    const full = mount(NowPlayingMix);
    expect(full.text()).toContain("Fire now");
    expect(full.find("select").exists()).toBe(true);
    const compact = mount(NowPlayingMix, { props: { compact: true } });
    expect(compact.text()).not.toContain("Fire now");
    expect(compact.find("select").exists()).toBe(false);
    expect(compact.text()).toContain("Now playing · 1");
  });

  it("Stop all stops everything, and says so when nothing plays", async () => {
    rows.value = [scene];
    await mount(NowPlayingMix).findAll("button").find((b) => b.text() === "Stop all")!.trigger("click");
    expect(stopAll).toHaveBeenCalledTimes(1);
    rows.value = [];
    expect(mount(NowPlayingMix).text()).toContain("Silence. Tap a pad to set the scene.");
  });
});
