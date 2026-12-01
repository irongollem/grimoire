// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref, shallowRef } from "vue";
import type { Held } from "@/lib/moments/presentedHold";
import type { PresentedThing } from "./usePresentedThing";

const h = vi.hoisted(() => ({ held: null as unknown, open: null as unknown, close: vi.fn(), route: { name: "play-home", params: {} as Record<string, string> } }));
vi.mock("./usePresentedMoment", () => ({ usePresentedMoment: () => ({ held: h.held, open: h.open, close: h.close }) }));
vi.mock("vue-router", async (importOriginal) => ({ ...(await importOriginal<typeof import("vue-router")>()), useRoute: () => h.route }));

import PresentedMoment from "./PresentedMoment.vue";

const face = { name: "Mira Vance", line: "Ferrywoman", portrait: null, focalPoint: null, description: null };
const npc: PresentedThing = { kind: "npc", id: "mira", face, to: { path: "/play/party", query: { npc: "mira" } } };
const board: PresentedThing = { kind: "noticeBoard", id: "b1", name: "Board", board: { id: "b1", name: "Board", surface: "cork", scatter: [], location_ids: [], pins: [] } };

const stubs = {
  AppModal: { props: ["open"], template: "<div v-if='open' data-modal><slot /></div>" },
  PresentedFace: { template: "<div data-face />" },
  PlayerNoticeBoard: { template: "<div data-board />" },
  AppButton: { props: ["label", "to"], template: "<button :data-to='JSON.stringify(to)'>{{ label }}</button>" },
};

function setup(thing: PresentedThing, over: { ended?: boolean; open?: boolean } = {}) {
  const held: Held<PresentedThing> = { ref: { kind: thing.kind, id: thing.id, at: "t1" }, thing, ended: over.ended ?? false };
  h.held = shallowRef(held);
  h.open = ref(over.open ?? true);
  return mount(PresentedMoment, { global: { stubs } });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.route = { name: "play-home", params: {} };
});

describe("PresentedMoment", () => {
  it("says the DM shows you, and offers to read about the person", () => {
    const w = setup(npc);
    expect(w.get("[data-presented-eyebrow]").text()).toBe("Your DM shows you");
    expect(w.get("[data-presented-read]").text()).toBe("Read about Mira Vance");
  });

  // Bug: after the DM stopped, the card still said the DM was showing it.
  it("says the DM has moved on once it has ended", () => {
    expect(setup(npc, { ended: true }).get("[data-presented-eyebrow]").text()).toBe("Your DM has moved on");
  });

  it("reports whether a moment is up, for the layout", async () => {
    const w = setup(npc);
    expect(w.emitted("active")?.[0]).toEqual([true]);
    const closed = setup(npc, { open: false });
    expect(closed.emitted("active")?.[0]).toEqual([false]);
    expect(closed.find("[data-modal]").exists()).toBe(false);
  });

  it("closes from the close button", async () => {
    await setup(npc).get("[data-presented-close]").trigger("click");
    expect(h.close).toHaveBeenCalled();
  });

  // Bug: the board opened over its own page, a second copy of the board the player was already reading.
  it("is not shown over the notice board's own page", () => {
    h.route = { name: "play-notice-board", params: { id: "b1" } };
    const w = setup(board);
    expect(w.find("[data-modal]").exists()).toBe(false);
    expect(w.emitted("active")?.[0]).toEqual([false]);
  });
});
