// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PlaceReadTab from "./PlaceReadTab.vue";
import { placeRow } from "./tabTestKit";

const mountFor = (location: ReturnType<typeof placeRow>) =>
  mount(PlaceReadTab, { props: { location }, global: { stubs: { RichTextViewer: true, LocationStateControls: true, DmNoteBox: true } } });

describe("PlaceReadTab", () => {
  // Bug: empty headings over nothing, or a bare place losing Progress and the DM's note.
  it("leaves out a missing description and summary, never Progress or the note", () => {
    const wrapper = mountFor(placeRow("harbour", "city"));
    expect(wrapper.text()).not.toContain("Description");
    expect(wrapper.text()).not.toContain("What players read");
    expect(wrapper.findComponent({ name: "LocationStateControls" }).exists()).toBe(true);
    expect(wrapper.findComponent({ name: "DmNoteBox" }).exists()).toBe(true);
  });

  // Bug: the player summary not reaching the card.
  it("shows the players' summary", () => {
    expect(mountFor(placeRow("harbour", "city", { player_summary: "Smells of tar." })).text()).toContain("Smells of tar.");
  });
});
