// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import LevelUpWidget from "./LevelUpWidget.vue";

vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref([{ unspent_levels: 2 }, { unspent_levels: 0 }, { unspent_levels: 1 }]) }),
}));

describe("LevelUpWidget", () => {
  // Bug: the count showed levels rather than characters, or showed a 0 badge when no one was waiting.
  it("counts the characters holding a level to spend, in the compact tool", () => {
    const w = mount(LevelUpWidget, {
      global: {
        stubs: {
          RouterLink: { template: "<a><slot /></a>" },
          LevelGrantTool: { props: ["compact"], template: "<div data-testid='tool' :data-compact='compact' />" },
        },
      },
    });
    expect(w.text()).toContain("Level up");
    expect(w.text()).toContain("2");
    expect(w.get("[data-testid=tool]").attributes("data-compact")).toBeDefined();
  });
});
