import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import RestCallNotice from "./RestCallNotice.vue";

describe("RestCallNotice", () => {
  // Bug caught: a hero with no call pending told the DM called a rest.
  it("shows nothing when no rest was called", () => {
    expect(mount(RestCallNotice, { props: { called: null } }).text()).toBe("");
  });

  // Bug caught: a called short rest opening the long rest dialog (or the other way round), which would spend the wrong rest.
  it.each(["short", "long"] as const)("asks to take a %s rest when one was called", async (mode) => {
    const w = mount(RestCallNotice, { props: { called: mode } });
    expect(w.text()).toContain(`Your DM called a ${mode} rest`);
    await w.find("button").trigger("click");
    expect(w.emitted("take")).toEqual([[mode]]);
  });
});
