// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { reloadIsHeld } from "@/lib/reloadHolds";
import { useCampaignStore } from "@/stores/campaign";

const row = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));
vi.mock("@/lib/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row.value, error: null }) }) }) }) },
}));
vi.mock("@/lib/campaignLiveSync/rings", () => ({ onCampaignRing: () => () => {}, onCampaignReconcile: () => () => {} }));

import { usePlayerAudioStream } from "./usePlayerAudioStream";

const shared = { campaign_id: "c1", is_live: true, is_paused: false, track_url: "https://x/y.mp3", track_name: "Tide", position_seconds: 0, anchored_at: new Date(0).toISOString() };

async function listen() {
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
  let stream!: ReturnType<typeof usePlayerAudioStream>;
  const wrapper = mount(defineComponent({ setup() { stream = usePlayerAudioStream(); return () => null; } }));
  await flushPromises();
  return { stream, wrapper };
}

describe("a player's shared music and a waiting deploy (#1307)", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
  });

  // Bug: a deploy stopped a player's music, and the browser asks for a new tap before it may start again.
  it("holds the page load back while the player listens, and not before, after, or once the page is gone", async () => {
    row.value = shared;
    const { stream, wrapper } = await listen();
    expect(reloadIsHeld()).toBe(false);
    stream.join();
    expect(reloadIsHeld()).toBe(true);
    stream.leave();
    expect(reloadIsHeld()).toBe(false);
    stream.join();
    wrapper.unmount();
    expect(reloadIsHeld()).toBe(false);
  });

  // Bug: joined once, a player with nothing playing held every later build back.
  it("does not hold it while the DM has the music paused or shares nothing", async () => {
    row.value = { ...shared, is_paused: true };
    const paused = await listen();
    paused.stream.join();
    expect(reloadIsHeld()).toBe(false);
    paused.wrapper.unmount();
    row.value = { ...shared, is_live: false };
    const off = await listen();
    off.stream.join();
    expect(reloadIsHeld()).toBe(false);
    off.wrapper.unmount();
  });
});
