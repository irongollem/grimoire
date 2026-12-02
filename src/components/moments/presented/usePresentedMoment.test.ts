// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { PresentationRef } from "@/lib/moments/presented";
import type { Resolution } from "@/lib/moments/presentedHold";
import type { PresentedThing } from "./usePresentedThing";

const state = vi.hoisted(() => ({ live: null as unknown, resolution: null as unknown }));
vi.mock("@/composables/campaign/usePresentation", async () => {
  const { computed: c } = await import("vue");
  return { usePresented: () => c(() => (state.live as { value: unknown }).value) };
});
vi.mock("./usePresentedThing", async () => {
  const { computed: c } = await import("vue");
  return { usePresentedThing: () => c(() => (state.resolution as { value: unknown }).value) };
});

import { useCampaignStore } from "@/stores/campaign";
import { usePresentedMoment } from "./usePresentedMoment";

const live = ref<PresentationRef | null>(null);
const resolution = ref<Resolution<PresentedThing>>({ state: "missing" });
state.live = live;
state.resolution = resolution;

const mira = (at: string): PresentationRef => ({ kind: "npc", id: "mira", at });
const thing = (name: string): PresentedThing => ({ kind: "npc", id: "mira", face: { name, line: null, portrait: null, focalPoint: null, description: null }, to: "/play/party" });

function mountMoment() {
  let out!: ReturnType<typeof usePresentedMoment>;
  const app = createApp(defineComponent({ setup() { out = usePresentedMoment(); return () => h("div"); } }));
  app.mount(document.createElement("div"));
  return out;
}
async function present(at: string, name = "Mira") {
  live.value = mira(at);
  resolution.value = { state: "ready", thing: thing(name) };
  await nextTick();
}
async function stop() {
  live.value = null;
  resolution.value = { state: "missing" };
  await nextTick();
}

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "camp-1";
  live.value = null;
  resolution.value = { state: "missing" };
});

describe("a player's presentation", () => {
  it("opens when the DM presents something the player has", async () => {
    const m = mountMoment();
    await present("t1");
    expect(m.open.value).toBe(true);
    expect(m.held.value?.ended).toBe(false);
  });

  // Bug: the card vanished from the phone when the DM pressed Stop, in the middle of reading it.
  it("stays on screen after the DM stops, saying the DM has moved on, with its content intact", async () => {
    const m = mountMoment();
    await present("t1");
    await stop();
    expect(m.open.value).toBe(true);
    expect(m.held.value?.ended).toBe(true);
    expect(m.held.value?.thing).toMatchObject({ face: { name: "Mira" } });
  });

  it("closes, and goes away for good once the DM has already stopped", async () => {
    const m = mountMoment();
    await present("t1");
    await stop();
    m.close();
    expect(m.open.value).toBe(false);
    expect(m.held.value).toBeNull();
  });

  // Bug: presenting the same person again after a player closed the card did nothing on that player's phone.
  it("opens again when the same thing is presented again, a new moment", async () => {
    const m = mountMoment();
    await present("t1");
    m.close();
    expect(m.open.value).toBe(false);
    await present("t2");
    expect(m.open.value).toBe(true);
  });

  // Bug: a reload while the DM was still presenting brought back a card the player had already closed.
  it("does not reopen what this device closed, after a reload", async () => {
    const first = mountMoment();
    await present("t1");
    first.close();
    const reloaded = mountMoment();
    await nextTick();
    expect(reloaded.open.value).toBe(false);
  });

  it("shows a late joiner, or a reload, what is still on the table", async () => {
    live.value = mira("t1");
    resolution.value = { state: "ready", thing: thing("Mira") };
    const m = mountMoment();
    await nextTick();
    expect(m.open.value).toBe(true);
  });

  // Bug: a reload after the DM had stopped showed a card the player never saw.
  it("shows nothing for a presentation that ended before this device saw it", async () => {
    const m = mountMoment();
    await nextTick();
    expect(m.held.value).toBeNull();
    expect(m.open.value).toBe(false);
  });

  // Bug: a player who does not have the person was shown an empty card, or their name.
  it("shows nothing when the player cannot resolve what is presented", async () => {
    const m = mountMoment();
    live.value = mira("t1");
    resolution.value = { state: "missing" };
    await nextTick();
    expect(m.held.value).toBeNull();
    expect(m.open.value).toBe(false);
  });

  it("holds only one thing: the next presentation replaces the last", async () => {
    const m = mountMoment();
    await present("t1", "Mira");
    await present("t2", "Orin");
    expect(m.held.value?.thing).toMatchObject({ face: { name: "Orin" } });
    expect(m.held.value?.ref.at).toBe("t2");
  });
});
