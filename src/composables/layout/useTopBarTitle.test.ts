// @vitest-environment happy-dom
import { effectScope } from "vue";
import { describe, expect, it } from "vitest";
import { topBarTitle, useTopBarTitle } from "./useTopBarTitle";

describe("useTopBarTitle", () => {
  it("lets the newest registration win, and hands back to the older one when it leaves", () => {
    const a = effectScope();
    const b = effectScope();
    a.run(() => useTopBarTitle("Prep"));
    b.run(() => useTopBarTitle("At the table"));
    expect(topBarTitle.value).toBe("At the table");
    b.stop();
    expect(topBarTitle.value).toBe("Prep");
    a.stop();
    expect(topBarTitle.value).toBeNull();
  });

  it("steps aside while its getter returns null", () => {
    const a = effectScope();
    const b = effectScope();
    a.run(() => useTopBarTitle("Prep"));
    b.run(() => useTopBarTitle(() => null));
    expect(topBarTitle.value).toBe("Prep");
    a.stop();
    b.stop();
  });
});
