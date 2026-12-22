import { describe, expect, it } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import PlayerAtlasView from "./PlayerAtlasView.vue";

describe("PlayerAtlasView", () => {
  // Bug: a chat chip or unread row (`?open=`) landing on the Atlas with that place not on the table.
  it("turns an ?open= link into ?at= and keeps the rest of the query", async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/play/atlas", component: PlayerAtlasView }] });
    await router.push("/play/atlas?open=inn&tab=places");
    const wrapper = mount(PlayerAtlasView, { global: { plugins: [router], stubs: { AtlasShell: true } } });
    await flushPromises();
    expect(router.currentRoute.value.query).toEqual({ at: "inn", tab: "places" });
    expect(wrapper.find("atlas-shell-stub").exists()).toBe(true);
  });
});
