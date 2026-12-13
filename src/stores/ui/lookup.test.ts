import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useLookupUiStore } from "./lookup";

describe("useLookupUiStore", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: a second press of the hotkey, with the panel already open, not returning focus to the box.
  it("asks for focus on every open, not only the first", () => {
    const lookup = useLookupUiStore();
    lookup.openPanel();
    lookup.openPanel();
    expect([lookup.open, lookup.focusRequest]).toEqual([true, 2]);
  });

  // Bug caught: showing a record from a link also pulling the caret into the search box (a phone keyboard over it).
  it("shows a subject without asking for focus", () => {
    const lookup = useLookupUiStore();
    lookup.show({ kind: "condition", name: "Prone" });
    expect([lookup.open, lookup.focusRequest]).toEqual([true, 0]);
    expect(lookup.subject).toEqual({ kind: "condition", name: "Prone" });
  });
});
