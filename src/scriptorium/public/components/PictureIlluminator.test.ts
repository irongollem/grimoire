import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bake: vi.fn(),
  toast: { error: vi.fn() },
}));
vi.mock("@/scriptorium/illuminator/lib/bakeUpload", () => ({ bakeAndUpload: mocks.bake }));
vi.mock("@/composables/useToast", () => ({ useToast: () => mocks.toast }));
vi.mock("@/lib/supabase", () => ({ getCurrentUser: () => ({ id: "u1" }) }));

import PictureIlluminator from "./PictureIlluminator.vue";

const SRC = "https://cdn/original.webp";
const STEP = { type: "grade" };
const recipe = (steps: unknown[]) => ({ v: 1, seed: 1, steps });
const workbench = {
  props: ["original", "settings", "documentId", "artLook", "doneLabel", "saving"],
  emits: ["done", "flatten", "cancel"],
  template: "<i data-testid='wb' />",
};
const mountIt = () => mount(PictureIlluminator, {
  props: { src: SRC, name: "Rowan", campaignId: "c1" },
  global: { stubs: { IlluminatorWorkbench: workbench } },
});

beforeEach(() => {
  mocks.bake.mockReset().mockResolvedValue({ url: "https://cdn/baked.webp", hash: "h" });
  mocks.toast.error.mockReset();
});

describe("PictureIlluminator", () => {
  it("opens the workbench on the picture with no book", () => {
    const wb = mountIt().getComponent(workbench);
    expect(wb.props()).toMatchObject({ original: SRC, settings: null, documentId: null, artLook: null, doneLabel: "Done" });
  });

  // Bug: Done handed the original URL back, so the entity kept its old picture.
  it("bakes the recipe and emits the stored picture's URL on Done", async () => {
    const w = mountIt();
    const settings = recipe([STEP]);
    w.getComponent(workbench).vm.$emit("done", settings);
    await flushPromises();
    expect(mocks.bake).toHaveBeenCalledWith(SRC, settings, "u1");
    expect(w.emitted("done")).toEqual([["https://cdn/baked.webp"]]);
  });

  // Bug: Done on an untouched picture stored a duplicate and replaced the picture with it.
  it("does not bake a recipe with no steps; it cancels", async () => {
    const w = mountIt();
    w.getComponent(workbench).vm.$emit("done", recipe([]));
    await flushPromises();
    expect(mocks.bake).not.toHaveBeenCalled();
    expect(w.emitted("done")).toBeUndefined();
    expect(w.emitted("cancel")).toHaveLength(1);
  });

  it("emits a flattened picture's URL as done", () => {
    const w = mountIt();
    w.getComponent(workbench).vm.$emit("flatten", "https://cdn/flat.webp");
    expect(w.emitted("done")).toEqual([["https://cdn/flat.webp"]]);
  });

  // Bug: a failed bake closed the workbench and lost the author's edits.
  it("toasts and stays open when the bake fails", async () => {
    mocks.bake.mockRejectedValue(new Error("Could not store"));
    const w = mountIt();
    w.getComponent(workbench).vm.$emit("done", recipe([STEP]));
    await flushPromises();
    expect(mocks.toast.error).toHaveBeenCalledWith("Could not store");
    expect(w.emitted("done")).toBeUndefined();
    expect(w.emitted("cancel")).toBeUndefined();
  });
});
