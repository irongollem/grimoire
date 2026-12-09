import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { bucket: string; stem: string }) => (key.stem === "u/ai" ? { model: "m", provider: "p", edited: false } : null)),
}));
const reduced = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/motion", () => ({ prefersReducedMotion: () => reduced.on }));
const device = vi.hoisted(() => ({ files: new Map<string, File>() }));
vi.mock("@/lib/mapImport/localMedia", () => ({
  getLocalMap: (key: string) => Promise.resolve(device.files.get(key) ?? null),
  saveLocalMap: () => Promise.resolve(true),
}));

import MapStackImage from "./MapStackImage.vue";
import { forgetAiArtAnswers, useHideAiArt } from "@/composables/ai/useHideAiArt";
import type { MapStack } from "@/lib/locations/mapStack";

function stackOf(over: Partial<MapStack>): MapStack {
  return {
    picture: null,
    drawing: null,
    standing: null,
    primary: null,
    frameCalibration: null,
    blank: null,
    hasAnyLayer: false,
    motion: null,
    ...over,
  };
}

/** happy-dom's HTMLImageElement doesn't derive naturalWidth/Height from a
 *  `src` the way a real browser would, so a `load` test sets them by hand
 *  before firing the event — the same trick any DOM-measurement test needs. */
function setNatural(img: Element, w: number, h: number) {
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
}

describe("MapStackImage", () => {
  it("renders nothing for a stack with no layer at all", () => {
    const wrapper = mount(MapStackImage, { props: { stack: stackOf({}) } });
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.find("div").exists()).toBe(false);
  });

  it("emits measured immediately with cols*cellPx for a blank grid", () => {
    const stack = stackOf({
      blank: { cols: 10, rows: 6, cellPx: 64 },
      hasAnyLayer: true,
    });
    const wrapper = mount(MapStackImage, { props: { stack } });
    expect(wrapper.emitted("measured")).toEqual([[640, 384]]);
    // The ground is an SVG with an intrinsic ratio: attributes, not a style.
    const ground = wrapper.find("svg");
    expect(ground.element.tagName.toLowerCase()).toBe("svg");
    expect(ground.attributes("width")).toBe("640");
    expect(ground.attributes("height")).toBe("384");
    expect(ground.attributes("viewBox")).toBe("0 0 640 384");
  });

  it("lays the standing half over the drawing, and hides it with the drawing", () => {
    const drawing = { kind: "drawing" as const, url: "/ground.webp", calibration: null };
    const stack = stackOf({ drawing, primary: drawing, standing: { url: "/stand.webp" }, hasAnyLayer: true });
    const wrapper = mount(MapStackImage, { props: { stack } });
    const urls = wrapper.findAll("img").map((i) => i.attributes("src"));
    expect(urls).toEqual(["/ground.webp", "/stand.webp"]);

    const hidden = mount(MapStackImage, { props: { stack, visible: { picture: true, drawing: false } } });
    expect(hidden.findAll("img")[1]!.attributes("style")).toContain("visibility: hidden");
  });

  it("draws no standing image over a picture", () => {
    const picture = { kind: "picture" as const, url: "/picture.webp", calibration: null };
    const stack = stackOf({ picture, primary: picture, standing: { url: "/stand.webp" }, hasAnyLayer: true });
    expect(mount(MapStackImage, { props: { stack } }).findAll("img")).toHaveLength(1);
  });

  it("places the picture under the drawing with a % style from placePicture once both are measured", async () => {
    const stack = stackOf({
      picture: { kind: "picture", url: "/picture.webp", calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 } },
      drawing: { kind: "drawing", url: "/drawing.webp", calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 } },
      primary: { kind: "drawing", url: "/drawing.webp", calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 } },
      hasAnyLayer: true,
    });
    const wrapper = mount(MapStackImage, { props: { stack } });

    const imgs = wrapper.findAll("img");
    expect(imgs).toHaveLength(2);
    const pictureImg = imgs.find((i) => i.attributes("src") === "/picture.webp")!;
    const drawingImg = imgs.find((i) => i.attributes("src") === "/drawing.webp")!;

    // Before both natural sizes are known, the picture covers the whole box.
    expect(pictureImg.attributes("style")).toContain("width: 100%");
    // Paint order: the Picture is absolutely positioned, so the Drawing must
    // be positioned too or it paints beneath the Picture it should show
    // through to (found in the wave-1 visual pass).
    expect(wrapper.find('img[alt="Location map"]').classes()).toContain("relative");

    setNatural(drawingImg.element as HTMLImageElement, 1000, 1000);
    await drawingImg.trigger("load");
    setNatural(pictureImg.element as HTMLImageElement, 1000, 1000);
    await pictureImg.trigger("load");

    // Same calibration on both ends, same natural size → the picture exactly
    // fills the drawing's box: a 0/0/100%/100% placement, but now COMPUTED
    // via placePicture rather than the pre-measurement fallback.
    const style = pictureImg.attributes("style")!;
    expect(style).toContain("left: 0%");
    expect(style).toContain("top: 0%");
    expect(style).toContain("width: 100%");
    expect(style).toContain("height: 100%");
    expect(wrapper.emitted("measured")).toEqual([[1000, 1000]]);
  });

  it("keeps the primary's box in flow (visibility, not display) when hidden", () => {
    const stack = stackOf({
      picture: { kind: "picture", url: "/picture.webp", calibration: null },
      primary: { kind: "picture", url: "/picture.webp", calibration: null },
      hasAnyLayer: true,
    });
    const wrapper = mount(MapStackImage, {
      props: { stack, visible: { picture: false, drawing: true } },
    });
    const img = wrapper.find("img");
    expect(img.exists()).toBe(true);
    expect(img.attributes("style")).toContain("visibility: hidden");
    // Still present with its sizing classes — display is never set to none.
    expect(img.attributes("style")).not.toContain("display: none");
    expect(img.classes()).toContain("block");
  });

  it("emits failed when the primary image errors, and nothing for a blank grid's own load", async () => {
    const stack = stackOf({
      picture: { kind: "picture", url: "/broken.webp", calibration: null },
      primary: { kind: "picture", url: "/broken.webp", calibration: null },
      hasAnyLayer: true,
    });
    const wrapper = mount(MapStackImage, { props: { stack } });
    await wrapper.find("img").trigger("error");
    expect(wrapper.emitted("failed")).toHaveLength(1);
  });

  describe("what each visibility toggle hides", () => {
    const cal = { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 };
    const drawingOverPicture = () => {
      const drawing = { kind: "drawing" as const, url: "/drawing.webp", calibration: cal };
      return stackOf({
        picture: { kind: "picture", url: "/picture.webp", calibration: cal },
        drawing,
        primary: drawing,
        hasAnyLayer: true,
      });
    };
    const style = (wrapper: ReturnType<typeof mount>, src: string) => wrapper.find(`img[src='${src}']`).attributes("style") ?? "";

    it("hides the picture under a drawing without hiding the drawing", () => {
      const wrapper = mount(MapStackImage, { props: { stack: drawingOverPicture(), visible: { picture: false, drawing: true } } });
      expect(style(wrapper, "/picture.webp")).toContain("visibility: hidden");
      expect(style(wrapper, "/drawing.webp")).not.toContain("visibility: hidden");
    });

    it("hides the drawing without hiding the picture beneath it", () => {
      const wrapper = mount(MapStackImage, { props: { stack: drawingOverPicture(), visible: { picture: true, drawing: false } } });
      expect(style(wrapper, "/drawing.webp")).toContain("visibility: hidden");
      expect(style(wrapper, "/picture.webp")).not.toContain("visibility: hidden");
    });

    it("forgets the old sizes when the drawing is swapped, so the picture covers the box until the new one loads", async () => {
      const picture = { kind: "picture" as const, url: "/picture.webp", calibration: { ...cal, cells_per_image_width: 20 } };
      const wide = { ...drawingOverPicture(), picture };
      const wrapper = mount(MapStackImage, { props: { stack: wide } });
      const drawingImg = wrapper.find("img[src='/drawing.webp']");
      const pictureImg = wrapper.find("img[src='/picture.webp']");
      setNatural(drawingImg.element, 1000, 1000);
      await drawingImg.trigger("load");
      setNatural(pictureImg.element, 1000, 1000);
      await pictureImg.trigger("load");
      // Twice the cells across: the picture is laid out twice as wide as the drawing.
      expect(style(wrapper, "/picture.webp")).toContain("width: 200%");

      const next = { kind: "drawing" as const, url: "/drawing-2.webp", calibration: cal };
      await wrapper.setProps({ stack: { ...wide, drawing: next, primary: next } });
      expect(style(wrapper, "/picture.webp")).toContain("width: 100%");
    });
  });
});


describe("MapStackImage moving Picture (#1125 decision 6)", () => {
  const picture = { kind: "picture" as const, url: "/picture.webp", calibration: null };
  const motionOf = (kind: "video" | "animated") => ({
    key: "loc-1",
    motion: { kind, file_name: "r.mp4", mime: "video/mp4", bytes: 4, width: 8, height: 8 },
  });
  const stackFor = (kind: "video" | "animated") => stackOf({ picture, primary: picture, hasAnyLayer: true, motion: motionOf(kind) });

  beforeEach(() => {
    reduced.on = false;
    device.files.clear();
    URL.createObjectURL = () => "blob:movie";
    URL.revokeObjectURL = () => undefined;
  });

  it("plays the DM's video in place of the still when this device has the file", async () => {
    device.files.set("loc-1", new File(["abcd"], "r.mp4"));
    const wrapper = mount(MapStackImage, { props: { stack: stackFor("video") } });
    await flushPromises();
    expect(wrapper.find("video").attributes("src")).toBe("blob:movie");
    expect(wrapper.find("img").exists()).toBe(false);
  });

  it("swaps an animated image's src for the device file", async () => {
    device.files.set("loc-1", new File(["abcd"], "r.gif"));
    const wrapper = mount(MapStackImage, { props: { stack: stackFor("animated") } });
    await flushPromises();
    expect(wrapper.find("img").attributes("src")).toBe("blob:movie");
  });

  it("keeps the still when the file is missing, and under reduced motion", async () => {
    const missing = mount(MapStackImage, { props: { stack: stackFor("video") } });
    await flushPromises();
    expect(missing.find("video").exists()).toBe(false);
    expect(missing.find("img").attributes("src")).toBe("/picture.webp");

    device.files.set("loc-1", new File(["abcd"], "r.mp4"));
    reduced.on = true;
    const calm = mount(MapStackImage, { props: { stack: stackFor("video") } });
    await flushPromises();
    expect(calm.find("video").exists()).toBe(false);
    expect(calm.find("img").attributes("src")).toBe("/picture.webp");
  });

  it("never moves a stack without motion (what a player's stack is)", async () => {
    device.files.set("loc-1", new File(["abcd"], "r.mp4"));
    const wrapper = mount(MapStackImage, { props: { stack: stackOf({ picture, primary: picture, hasAnyLayer: true }) } });
    await flushPromises();
    expect(wrapper.find("video").exists()).toBe(false);
  });
});

// #1178: the primary layer's natural box is the frame, so a hidden AI picture keeps its box but is not painted.
describe("MapStackImage hides AI-made pictures", () => {
  const AI = "https://cdn.test/npc-portraits/u/ai.webp";
  const { setHideAiArt } = useHideAiArt();
  beforeEach(() => forgetAiArtAnswers());
  afterEach(() => setHideAiArt(false));

  // Bug: the AI primary picture paints (or the frame collapses so the pins overlay has no box).
  it("keeps an AI primary in the layout but not painted, and leaves its standing half out", async () => {
    setHideAiArt(true);
    const drawing = { kind: "drawing" as const, url: AI, calibration: null };
    const w = mount(MapStackImage, { props: { stack: stackOf({ drawing, primary: drawing, standing: { url: AI }, hasAnyLayer: true }) } });
    await flushPromises();
    const imgs = w.findAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]!.attributes("style")).toContain("visibility: hidden");
  });

  // Bug: the Picture under a Drawing is not covered by the primary's gate.
  it("leaves an AI Picture under a Drawing out", async () => {
    setHideAiArt(true);
    const drawing = { kind: "drawing" as const, url: "/drawing.webp", calibration: null };
    const picture = { kind: "picture" as const, url: AI, calibration: null };
    const w = mount(MapStackImage, { props: { stack: stackOf({ drawing, picture, primary: drawing, hasAnyLayer: true }) } });
    await flushPromises();
    expect(w.findAll("img").map((i) => i.attributes("src"))).not.toContain(AI);
  });
});
