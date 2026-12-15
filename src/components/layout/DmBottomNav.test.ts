// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

const route = await vi.hoisted(async () => (await import("vue")).reactive({ path: "/" }));
vi.mock("vue-router", () => ({ useRoute: () => route, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/campaign/useTableAccess", () => ({ useTableAccess: () => ({ open: { value: false } }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ currentRole: "dm" }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ dmMode: "prep" }) }));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => true }) }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));

import DmBottomNav from "./DmBottomNav.vue";

const Sheet = defineComponent({ name: "DmNavMoreSheet", props: ["open"], setup: () => () => h("div") });

describe("DmBottomNav", () => {
  it("closes the More sheet when a link inside it leaves the page", async () => {
    const wrapper = mount(DmBottomNav, {
      global: { stubs: { DmNavMoreSheet: Sheet, DiceRoller: true, RouterLink: true }, directives: { prefetch: {} } },
    });
    await wrapper.get('[data-test="bar-more"]').trigger("click");
    const sheet = wrapper.getComponent(Sheet);
    expect(sheet.props("open")).toBe(true);
    route.path = "/notes/n1";
    await flushPromises();
    expect(sheet.props("open")).toBe(false);
  });
});
