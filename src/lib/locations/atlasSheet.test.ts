import { describe, expect, it } from "vitest";
import { asSheetHeight, clampSheetPx, cycleHeight, HANDLE_PX, nearestHeight, sheetPx, stepHeight } from "./atlasSheet";

// Frame 17 is drawn at 390x844: 726px between the bars, the sheet at rest 266px tall (app convention: 37%).
const AVAILABLE = 726;

describe("sheetPx", () => {
  it("takes 37% at rest and 82% raised, and only the handle strip when folded to it", () => {
    expect(sheetPx("rest", AVAILABLE)).toBe(269);
    expect(sheetPx("raised", AVAILABLE)).toBe(595);
    expect(sheetPx("handle", AVAILABLE)).toBe(HANDLE_PX);
  });

  // Bug: a screen not yet measured (0px) giving a negative or handle-sized-over-nothing sheet.
  it("never grows past the space it is given, nor below the handle at rest", () => {
    expect(sheetPx("handle", 10)).toBe(10);
    expect(sheetPx("rest", 40)).toBe(HANDLE_PX);
  });
});

describe("clampSheetPx", () => {
  it("holds a drag between the handle and the raised stop", () => {
    expect(clampSheetPx(5, AVAILABLE)).toBe(HANDLE_PX);
    expect(clampSheetPx(9999, AVAILABLE)).toBe(595);
    expect(clampSheetPx(300, AVAILABLE)).toBe(300);
  });
});

describe("nearestHeight", () => {
  // Boundary between rest (269) and raised (595) is 432.
  it.each([
    [431, "rest"],
    [433, "raised"],
    // Between handle (36) and rest (269) the boundary is 152.5.
    [152, "handle"],
    [153, "rest"],
  ])("lets go at %ipx and settles on %s", (px, want) => {
    expect(nearestHeight(px, 0, AVAILABLE)).toBe(want);
  });

  // Bug: ignoring the flick, so a quick swipe up from rest snaps back to rest.
  it("carries a fast upward flick past the nearest stop", () => {
    expect(nearestHeight(300, 1.2, AVAILABLE)).toBe("raised");
    expect(nearestHeight(300, 0, AVAILABLE)).toBe("rest");
  });

  // Bug: velocity sign flipped, so a swipe down raises the sheet.
  it("carries a fast downward flick down to the handle", () => {
    expect(nearestHeight(269, -1.2, AVAILABLE)).toBe("handle");
  });

  it("never settles above raised however hard the flick", () => {
    expect(nearestHeight(595, 50, AVAILABLE)).toBe("raised");
  });
});

describe("cycleHeight", () => {
  it.each([
    ["rest", "raised"],
    ["raised", "rest"],
    ["handle", "rest"],
  ] as const)("a tap on %s goes to %s", (from, to) => {
    expect(cycleHeight(from)).toBe(to);
  });
});

describe("stepHeight", () => {
  it("steps one stop and stops at the ends", () => {
    expect(stepHeight("rest", 1)).toBe("raised");
    expect(stepHeight("rest", -1)).toBe("handle");
    expect(stepHeight("raised", 1)).toBe("raised");
    expect(stepHeight("handle", -1)).toBe("handle");
  });
});

describe("asSheetHeight", () => {
  // Bug: a stale or hand-edited stored value leaving the sheet with no height.
  it("falls back to rest for a stored value that is not a stop", () => {
    expect(asSheetHeight("tall")).toBe("rest");
    expect(asSheetHeight(null)).toBe("rest");
    expect(asSheetHeight("raised")).toBe("raised");
  });
});
