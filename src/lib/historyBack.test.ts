import { describe, expect, it } from "vitest";
import type { Router } from "vue-router";
import { historyBack } from "./historyBack";

const routerWith = (options: unknown) => ({ options }) as unknown as Pick<Router, "options">;

describe("historyBack", () => {
  it("returns the path the entry came from", () => {
    expect(historyBack(routerWith({ history: { state: { back: "/play/home" } } }))).toBe("/play/home");
  });

  it("returns null when there is no string to go back to, instead of handing a caller something to navigate to", () => {
    expect(historyBack(routerWith({ history: { state: { back: null } } }))).toBeNull();
    expect(historyBack(routerWith({ history: { state: { back: 3 } } }))).toBeNull();
    expect(historyBack(routerWith({ history: { state: null } }))).toBeNull();
    expect(historyBack(routerWith(undefined))).toBeNull();
  });
});
