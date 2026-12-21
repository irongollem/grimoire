// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasPlacingSlip from "./AtlasPlacingSlip.vue";

const props = { ghosts: 11, matched: 4, placeName: "Redbrook", leftOver: [{ id: "x", name: "Mill cellar", reason: "under Raven Mill" }] };
const button = (w: ReturnType<typeof mount>, label: string) => w.findAll("button").find((b) => b.text() === label)!;

describe("AtlasPlacingSlip", () => {
  // Frame 11: "Placing 11 of 12. 4 matched ...; 7 are spread inside Redbrook." Bug: total forgetting the left-over, or the spread count not the remainder.
  it("counts what is placed against everything off the map, matched and spread apart", () => {
    const text = mount(AtlasPlacingSlip, { props }).text();
    expect(text).toContain("Placing 11 of 12.");
    expect(text).toContain("4 matched a drawn building by name");
    expect(text).toContain("7 are spread inside Redbrook");
    expect(text).toContain("Mill cellar (under Raven Mill)");
  });

  // Bug: a matched sentence claiming "0 matched" when nothing was.
  it("leaves out the matched sentence when no place matched a building", () => {
    const text = mount(AtlasPlacingSlip, { props: { ...props, matched: 0, leftOver: [] } }).text();
    expect(text).not.toContain("matched");
    expect(text).toContain("11 are spread inside Redbrook");
    // Bug: the leading space of the sentence was trimmed by the template, so it read "of 11.11 are spread".
    expect(text).toContain("of 11. 11 are spread");
  });

  // Bug: Accept firing on Cancel, or enabled with nothing to write.
  it("accepts and cancels separately, and cannot accept nothing", async () => {
    const w = mount(AtlasPlacingSlip, { props });
    await button(w, "Accept 11").trigger("click");
    expect(w.emitted("accept")).toHaveLength(1);
    expect(w.emitted("cancel")).toBeUndefined();
    await button(w, "Cancel").trigger("click");
    expect(w.emitted("cancel")).toHaveLength(1);
    const empty = mount(AtlasPlacingSlip, { props: { ...props, ghosts: 0 } });
    expect(button(empty, "Accept 0").attributes("disabled")).toBeDefined();
  });
});
