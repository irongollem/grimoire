// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { readClosedPresentation, writeClosedPresentation } from "./presentedClosed";

describe("the closed presentation", () => {
  beforeEach(() => localStorage.clear());

  it("is remembered so a reload does not reopen it", () => {
    writeClosedPresentation("camp-1", "t1");
    expect(readClosedPresentation("camp-1")).toBe("t1");
  });

  // Bug: closing in one campaign hid the DM's cards in every other campaign on the device.
  it("is kept per campaign", () => {
    writeClosedPresentation("camp-1", "t1");
    expect(readClosedPresentation("camp-2")).toBeNull();
  });
});
