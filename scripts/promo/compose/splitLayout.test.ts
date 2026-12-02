import { describe, expect, it } from "vitest";
import { SPLIT_GAP, splitHalves } from "./splitLayout";

const phone = { surface: "phone" as const, size: { width: 1170, height: 2079 } };
const desktop = { surface: "desktop" as const, size: { width: 2880, height: 1800 } };

describe("splitHalves", () => {
  it("stacks this clip over the other with the gap between, inside the Reel's frame under the caption band", () => {
    const [a, b] = splitHalves(phone, desktop);
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.h + SPLIT_GAP - 1);
    expect(a.y).toBeGreaterThanOrEqual(430);
    expect(b.y + b.h).toBeLessThanOrEqual(1920 - 100);
    for (const h of [a, b]) {
      expect(h.x).toBeGreaterThanOrEqual(0);
      expect(h.x + h.w).toBeLessThanOrEqual(1080);
    }
  });
  it("shows a laptop whole at full width and gives the phone the rest, wide enough to read and cut at the bottom", () => {
    const [a, b] = splitHalves(desktop, phone);
    expect([a.w, a.h, a.fit]).toEqual([960, 600, "contain"]);
    expect(b.fit).toBe("top");
    expect(b.w).toBe(760);
    expect(a.h + SPLIT_GAP + b.h).toBe(1364);
    const [c, d] = splitHalves(phone, desktop);
    expect([c.h, d.h]).toEqual([b.h, a.h]);
  });
  it("gives yuv420p even sizes", () => {
    for (const h of [...splitHalves(phone, desktop), ...splitHalves(phone, phone)]) expect([h.w % 2, h.h % 2]).toEqual([0, 0]);
  });
  it("footage fills its half and crops", () => {
    expect(splitHalves({ surface: "footage", size: { width: 1080, height: 1920 } }, phone)[0].fit).toBe("cover");
  });
});
