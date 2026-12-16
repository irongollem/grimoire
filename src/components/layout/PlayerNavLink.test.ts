import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { RouterLinkStub } from "@/test/routerLinkStub";
import { ALL_PLAYER_NAV } from "@/lib/playerNav";
import PlayerNavLink, { type PlayerNavShape } from "./PlayerNavLink.vue";

vi.mock("vue-router", () => ({ useRoute: () => ({ path: "/play/character/edit" }) }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));

const render = (id: string, shape: PlayerNavShape, props: { count?: number; unread?: boolean } = {}) => {
  const item = ALL_PLAYER_NAV.find((i) => i.id === id);
  if (!item) throw new Error(`no nav item ${id}`);
  return mount(PlayerNavLink, {
    props: { item, shape, ...props },
    global: { stubs: { RouterLink: RouterLinkStub }, directives: { prefetch: {} } },
  });
};

describe("PlayerNavLink (#1437 y5)", () => {
  // Bug caught: a folded sidebar of nameless icons, or a name that hides the waiting count from a screen reader.
  it.each([
    ["journal", {}, "Journal"],
    ["journal", { unread: true }, "Journal, new"],
    ["hearth", { count: 2, unread: true }, "Hearth, 2 waiting"],
  ])("names the glyph-only %s link %o", (id, props, name) => {
    const wrapper = render(id, "glyph", props);
    expect(wrapper.attributes("aria-label")).toBe(name);
    expect(wrapper.attributes("title")).toBe(name.split(",")[0]);
  });

  // Bug caught: the Character tab going dark on its own sub-pages.
  it("marks the tab of the section being read as the current page", () => {
    expect(render("character", "row").attributes("aria-current")).toBe("page");
    expect(render("journal", "row").attributes("aria-current")).toBeUndefined();
  });
});
