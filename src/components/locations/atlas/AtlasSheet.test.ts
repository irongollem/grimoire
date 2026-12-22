// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import AtlasSheet from "./AtlasSheet.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

const mountSheet = () => mount(AtlasSheet, { props: { available: 726 }, slots: { default: "<p>Read here</p>" } });
const handle = (w: ReturnType<typeof mountSheet>) => w.get('[role="slider"]');

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("AtlasSheet", () => {
  // Bug: the sheet's height drawn from the wrong stop, or not at all, so the map and the sheet fight for the screen.
  it("stands 37% of the space at rest, plus the paper's hidden bottom edge", () => {
    expect(mountSheet().get("section").attributes("style")).toContain("calc(269px + 0.75rem)");
  });

  // Bug: arrows or Enter on the handle doing nothing, leaving a keyboard no way to raise the sheet.
  it("raises on ArrowUp, folds to the handle on ArrowDown, and tells assistive tech the stop", async () => {
    const w = mountSheet();
    expect(handle(w).attributes("aria-valuetext")).toBe("Half open");
    await handle(w).trigger("keydown", { key: "ArrowUp" });
    expect(handle(w).attributes("aria-valuetext")).toBe("Raised");
    expect(w.get("section").attributes("style")).toContain("calc(595px");
    await handle(w).trigger("keydown", { key: "ArrowDown" });
    await handle(w).trigger("keydown", { key: "ArrowDown" });
    expect(useLocationsUiStore().atlasSheetHeight).toBe("handle");
  });

  // Bug: Enter on the focused handle scrolling the page or doing nothing instead of cycling.
  it("Enter cycles the height and is kept from the browser", async () => {
    const w = mountSheet();
    const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    handle(w).element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(useLocationsUiStore().atlasSheetHeight).toBe("raised");
  });

  // Bug: Tab swallowed by the handle, trapping the keyboard.
  it("leaves Tab to the browser", () => {
    const w = mountSheet();
    const event = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    handle(w).element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  // Bug: the body scrolling at rest (a half-read page under the map) or not scrolling once raised.
  it("scrolls its body only when raised", async () => {
    const w = mountSheet();
    const body = () => w.get("p").element.parentElement!;
    expect(body().className).toContain("overflow-clip");
    await handle(w).trigger("keydown", { key: "ArrowUp" });
    expect(body().className).toContain("overflow-y-auto");
  });

  // Bug: buttons of a handle-only sheet staying focusable behind its clipped body.
  it("takes the clipped body out of reach at handle height", async () => {
    const w = mountSheet();
    useLocationsUiStore().atlasSheetHeight = "handle";
    await w.vm.$nextTick();
    expect(w.get("p").element.parentElement!.hasAttribute("inert")).toBe(true);
  });

  // Bugs: focus landing below a clipped body scrolled a box the phone user cannot scroll back (the top row shifted),
  // or a visible element raising the sheet for nothing.
  describe("focus inside the clipped body", () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });
    const setup = (slot: string, elTop: number, elBottom: number) => {
      const w = mount(AtlasSheet, { props: { available: 726 }, slots: { default: slot }, attachTo: document.body });
      const body = w.get("button").element.parentElement!;
      body.getBoundingClientRect = () => rect(400, 600);
      w.get("button").element.getBoundingClientRect = () => rect(elTop, elBottom);
      return w;
    };

    it("raises the sheet when the focused element is below the fold", async () => {
      const w = setup("<button>Far</button>", 640, 680);
      await w.get("button").trigger("focusin");
      expect(useLocationsUiStore().atlasSheetHeight).toBe("raised");
      w.unmount();
    });

    it("leaves the sheet at rest when the focused element is in view", async () => {
      const w = setup("<button>Near</button>", 450, 490);
      await w.get("button").trigger("focusin");
      expect(useLocationsUiStore().atlasSheetHeight).toBe("rest");
      w.unmount();
    });

    it("comes back from raised showing the body from its top", async () => {
      const w = setup("<button>Far</button>", 450, 490);
      const body = w.get("button").element.parentElement!;
      await handle(w).trigger("keydown", { key: "ArrowUp" });
      body.scrollTop = 120;
      await handle(w).trigger("keydown", { key: "ArrowDown" });
      expect(body.scrollTop).toBe(0);
      w.unmount();
    });
  });
});
