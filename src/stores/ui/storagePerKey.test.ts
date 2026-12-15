// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { effectScope, nextTick } from "vue";
import { storagePerKey } from "./storagePerKey";

describe("storagePerKey", () => {
  beforeEach(() => localStorage.clear());

  it("still persists after the first asker is gone", async () => {
    const valueFor = storagePerKey<string>("test:choice", () => "a");
    const asker = effectScope();
    asker.run(() => valueFor("one"));
    asker.stop();
    valueFor("one").value = "b";
    await nextTick();
    expect(localStorage.getItem("test:choice:one")).toBe("b");
  });

  it("keeps one key's value out of another's", async () => {
    const valueFor = storagePerKey<string>("test:choice", () => "a");
    valueFor("one").value = "b";
    await nextTick();
    expect(valueFor("two").value).toBe("a");
  });
});
