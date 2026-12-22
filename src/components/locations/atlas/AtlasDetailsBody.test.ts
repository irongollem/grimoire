// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import type { Location } from "@/types/location.types";

const m = vi.hoisted(() => ({ phone: false }));
vi.mock("@/composables/useBreakpoint", async (original) => ({
  ...(await original<typeof import("@/composables/useBreakpoint")>()),
  useBelow: () => ref(m.phone),
}));

import AtlasDetailsBody from "./AtlasDetailsBody.vue";

const location = { id: "p", name: "p", location_type: "town", parent_id: null, tags: [] } as unknown as Location;
const stubs = {
  AtlasPlaceHead: { props: ["compact"], template: "<div data-testid='head' :data-compact='compact' />" },
  AtlasPlaceTabs: { props: ["compact"], template: "<div data-testid='tabs' :data-compact='compact' />" },
  LocationEditor: { props: { fullScreen: Boolean }, template: "<div data-testid='editor' :data-full='fullScreen' />" },
};
const mountBody = (editing: boolean) =>
  mount(AtlasDetailsBody, {
    props: { location, loading: false, failed: false, index: buildAtlasIndex([location]), todayYear: 1000, editing },
    global: { stubs },
    attachTo: document.body,
  });

describe("AtlasDetailsBody", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("gives the head and tabs their phone form below lg", () => {
    m.phone = true;
    const w = mountBody(false);
    expect(w.get("[data-testid=head]").attributes("data-compact")).toBe("true");
    expect(w.get("[data-testid=tabs]").attributes("data-compact")).toBe("true");
    w.unmount();
    m.phone = false;
    const desk = mountBody(false);
    expect(desk.get("[data-testid=head]").attributes("data-compact")).toBe("false");
    desk.unmount();
  });

  // Bug: the phone's writing opening inside the sheet, where the sheet's height clips the form.
  it("writes on a screen of its own on a phone, outside the sheet", () => {
    m.phone = true;
    const w = mountBody(true);
    const screen = document.body.querySelector("[data-testid=writing-screen]");
    expect(screen).not.toBeNull();
    expect(w.element.contains(screen)).toBe(false);
    expect(screen!.querySelector("[data-testid=editor]")!.getAttribute("data-full")).toBe("true");
    w.unmount();
  });

  it("writes in the card as before on a desk", () => {
    m.phone = false;
    const w = mountBody(true);
    expect(document.body.querySelector("[data-testid=writing-screen]")).toBeNull();
    expect(w.get("[data-testid=editor]").attributes("data-full")).toBe("false");
    w.unmount();
  });
});
