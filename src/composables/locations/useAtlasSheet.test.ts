import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, ref } from "vue";
import { useAtlasSheet, type SheetPointer } from "./useAtlasSheet";
import { useLocationsUiStore } from "@/stores/ui/locations";

// 726px between the bars (frame 17 at 390x844): rest 269, raised 595, handle 36.
const sheet = (available = 726) => effectScope().run(() => useAtlasSheet({ available: () => available }))!;
const at = (clientY: number, timeStamp: number, button = 0): SheetPointer => ({ clientY, pointerId: 1, timeStamp, button });

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("useAtlasSheet", () => {
  // Bug: a tap on the handle doing nothing, so the sheet can only be moved by dragging.
  it("a tap cycles rest to raised and back", () => {
    const s = sheet();
    for (const want of ["raised", "rest"]) {
      s.onPointerDown(at(500, 0));
      s.onPointerUp(at(500, 40));
      expect(s.height.value).toBe(want);
    }
  });

  // Bug: a finger wobble of a few px read as a drag, so a tap never cycles.
  it("treats a wobble under the slop as a tap", () => {
    const s = sheet();
    s.onPointerDown(at(500, 0));
    s.onPointerMove(at(496, 20));
    expect(s.dragging.value).toBe(false);
    s.onPointerUp(at(496, 40));
    expect(s.height.value).toBe("raised");
  });

  // Bug: the sheet not following the finger, or growing the wrong way.
  it("follows the finger up while dragging", () => {
    const s = sheet();
    s.onPointerDown(at(500, 0));
    s.onPointerMove(at(400, 200));
    expect(s.px.value).toBe(369);
    expect(s.dragging.value).toBe(true);
  });

  // Bug: a slow drag that ends nearer raised settling on rest because of a leftover velocity, or the reverse.
  it("settles a slow drag on the nearest stop", () => {
    const s = sheet();
    s.onPointerDown(at(500, 0));
    s.onPointerMove(at(340, 1000)); // 269 + 160 = 429: nearer rest (432 is the middle)
    s.onPointerUp(at(340, 1500)); // held still 500ms: no flick
    expect(s.height.value).toBe("rest");
    s.onPointerDown(at(500, 2000));
    s.onPointerMove(at(330, 3000)); // 269 + 170 = 439: nearer raised
    s.onPointerUp(at(330, 3500));
    expect(s.height.value).toBe("raised");
  });

  // Bug: ignoring the swipe's speed, so a quick flick up from rest bounces back to rest.
  it("a quick flick carries it on to the next stop", () => {
    const s = sheet();
    s.onPointerDown(at(500, 0));
    s.onPointerMove(at(420, 50)); // 80px in 50ms
    s.onPointerUp(at(420, 60));
    expect(s.height.value).toBe("raised");
  });

  // Bug: a cancelled touch (the browser took it for a scroll) leaving the sheet stuck mid-drag.
  it("goes back to where it was when the pointer is cancelled", () => {
    const s = sheet();
    s.onPointerDown(at(500, 0));
    s.onPointerMove(at(300, 100));
    s.onPointerCancel();
    expect(s.dragging.value).toBe(false);
    expect(s.px.value).toBe(269);
    expect(s.height.value).toBe("rest");
  });

  // Bug: a right-click on the handle starting a drag.
  it("ignores a button other than the primary one", () => {
    const s = sheet();
    s.onPointerDown(at(500, 0, 2));
    s.onPointerMove(at(300, 100));
    expect(s.dragging.value).toBe(false);
  });

  describe("keyboard", () => {
    it("arrows step one stop and stop at the ends", () => {
      const s = sheet();
      expect(s.onKeydown("ArrowUp")).toBe(true);
      expect(s.height.value).toBe("raised");
      s.onKeydown("ArrowUp");
      expect(s.height.value).toBe("raised");
      s.onKeydown("ArrowDown");
      s.onKeydown("ArrowDown");
      expect(s.height.value).toBe("handle");
      s.onKeydown("ArrowDown");
      expect(s.height.value).toBe("handle");
    });

    it.each(["Enter", " "])("%j does what a tap does", (key) => {
      const s = sheet();
      s.onKeydown(key);
      expect(s.height.value).toBe("raised");
    });

    // Bug: the sheet swallowing Tab and every other key, trapping the keyboard on the handle.
    it("leaves any other key alone", () => {
      const s = sheet();
      expect(s.onKeydown("Tab")).toBe(false);
      expect(useLocationsUiStore().atlasSheetHeight).toBe("rest");
    });
  });

  // Bug: the sheet height staying at the old pixels when the screen is resized (rotation, keyboard).
  it("re-measures when the space changes", () => {
    const available = ref(726);
    const s = effectScope().run(() => useAtlasSheet({ available: () => available.value }))!;
    expect(s.settledPx.value).toBe(269);
    available.value = 400;
    expect(s.settledPx.value).toBe(148);
  });
});
