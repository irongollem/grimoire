import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MobileEntityMetaRow from "./MobileEntityMetaRow.vue";

const line = (shown: number, total: number) =>
  mount(MobileEntityMetaRow, { props: { shown, total, plural: "NPCs" } }).text();

describe("MobileEntityMetaRow", () => {
  // Bug: an unfiltered list reads "269 of 269 NPCs".
  it("gives one count when everything is shown", () => {
    expect(line(269, 269)).toBe("269 NPCs");
  });

  // Bug: a filtered list hides how many there are, or how many matched.
  it("gives both counts when filtered", () => {
    expect(line(12, 269)).toBe("12 of 269 NPCs");
  });

  // Bug: a list of one reads "1 NPCs".
  it("keeps the long form for a list of one", () => {
    expect(line(1, 1)).toBe("1 of 1 NPCs");
  });
});
