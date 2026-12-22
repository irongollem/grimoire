import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useCutList } from "./useCutList";

const PLACES = ["Ashton", "Barrow", "Cinder", "Dunmere", "Elm", "Fallow", "Gallows Inn"];
const cut = () => useCutList(PLACES, "inside", (name, needle) => name.toLowerCase().includes(needle));

beforeEach(() => setActivePinia(createPinia()));

describe("useCutList", () => {
  // Bug: the cut applied before the filter, so a match past the fifth row cannot be found.
  it("finds a match far below the cut", () => {
    const list = cut();
    expect(list.shown.value).toHaveLength(5);
    list.filter.value = " inn ";
    expect(list.shown.value).toEqual(["Gallows Inn"]);
    expect([list.matchCount.value, list.total.value]).toEqual([1, 7]);
  });

  // Bug: "Show all" not surviving the drawer being shut and opened, or one list's choice opening another.
  it("shows everything once asked, for this list only", () => {
    cut().showAll.value = true;
    expect(cut().shown.value).toHaveLength(7);
    expect(useCutList(PLACES, "people", () => true).shown.value).toHaveLength(5);
  });
});
