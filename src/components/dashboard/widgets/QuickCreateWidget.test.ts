// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import QuickCreateWidget from "./QuickCreateWidget.vue";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

describe("QuickCreateWidget", () => {
  // Bug caught: a button that leaves the dashboard mid-session, or opens the sheet on another button's type.
  it("opens the sheet on the type pressed, with no link off the page", async () => {
    const { request, close } = useQuickCreate();
    const wrapper = mount(QuickCreateWidget, { global: { stubs: { DashboardWidget: { template: "<div><slot /></div>" } } } });
    expect(wrapper.find("a").exists()).toBe(false);
    const opened: unknown[] = [];
    for (const button of wrapper.findAll("button")) {
      close();
      await button.trigger("click");
      opened.push([button.text(), request.value?.type, request.value?.fullForm]);
    }
    expect(opened).toEqual([
      ["NPC", "npc", null],
      ["Quest", "quest", null],
      ["Note", "note", null],
      ["Encounter", "encounter", null],
      ["Location", "location", null],
    ]);
  });
});
