import { describe, it, expect } from "vitest";
import { applySavedOrder, keepUnseenKeys } from "./savedOrder";

const items = ["a", "b", "c", "d"].map((key) => ({ key }));
const keys = (order: readonly string[]) => applySavedOrder(items, order, (i) => i.key).map((i) => i.key);

describe("applySavedOrder", () => {
  // Bug caught: an empty saved order emptying or reshuffling the list of a fresh user.
  it("keeps the default order when nothing is saved", () => {
    expect(keys([])).toEqual(["a", "b", "c", "d"]);
  });

  // Bug caught: walking the default list instead of the saved one.
  it("puts saved keys in saved order", () => {
    expect(keys(["c", "a", "d", "b"])).toEqual(["c", "a", "d", "b"]);
  });

  // Bug caught: a key of a removed item leaving a hole or an undefined row.
  it("ignores a saved key no item has", () => {
    expect(keys(["d", "gone", "a", "b", "c"])).toEqual(["d", "a", "b", "c"]);
  });

  // Bug caught: a new item being dropped, or appended at the end instead of beside its neighbour.
  it("places an unmentioned item after the item that precedes it by default", () => {
    expect(keys(["d", "b", "a"])).toEqual(["d", "b", "c", "a"]);
  });

  // Bug caught: several new items in a row landing reversed, or a new first item not leading.
  it("keeps unmentioned neighbours in their default order, the first item at the front", () => {
    expect(keys(["d", "b"])).toEqual(["a", "d", "b", "c"]);
    expect(keys(["d", "a"])).toEqual(["d", "a", "b", "c"]);
  });
});

describe("keepUnseenKeys", () => {
  // Bug caught: saving over an order drops the key of an item out of sight, or parks it at the end.
  it("puts an unmentioned key back after the key that preceded it", () => {
    expect(keepUnseenKeys(["c", "a"], ["a", "b", "c"])).toEqual(["c", "a", "b"]);
  });

  // Bug caught: several unseen keys in a row landing reversed, or an unseen first key losing the front.
  it("keeps unseen neighbours in their saved order, the first key at the front", () => {
    expect(keepUnseenKeys(["d"], ["a", "b", "c", "d"])).toEqual(["a", "b", "c", "d"]);
  });
});
