// @vitest-environment happy-dom
import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import LocationNoticeBoards from "./LocationNoticeBoards.vue";

const mocks = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/composables/locations/useLocationPlacements", async () => {
  const { ref } = await import("vue");
  return { useLocationPlacements: () => ({ data: ref(mocks.rows) }) };
});

const row = (id: string, o: object) => ({
  id, trap_id: null, dungeon_feature_id: null, roll_table_id: null, loot_table_id: null,
  library_trap_id: null, library_dungeon_feature_id: null, notice_board_id: null, ...o,
});

const mountIt = () =>
  mount(LocationNoticeBoards, {
    props: { locationId: "inn 1" },
    global: { stubs: { RouterLink: RouterLinkStub, AppButton: { props: ["to", "label"], template: "<a :href='to'>{{ label }}</a>" } } },
  });

describe("LocationNoticeBoards", () => {
  // Bug: the section listing every placement (traps, tables) instead of only the boards.
  it("lists only the notice_board placements, linking to the board", () => {
    mocks.rows = [
      row("p1", { trap_id: "t1" }),
      row("p2", { notice_board_id: "b1", notice_board: { id: "b1", name: "The Gilded Wall" } }),
    ];
    const w = mountIt();
    const links = w.findAllComponents(RouterLinkStub);
    expect(links).toHaveLength(1);
    expect(links[0].props("to")).toBe("/notice-boards/b1");
    expect(w.text()).toContain("The Gilded Wall");
  });

  // Bug: the new-board link losing the place it was started from, so the board hangs nowhere.
  it("offers a new board that carries this place in ?at=", () => {
    mocks.rows = [];
    const w = mountIt();
    expect(w.text()).toContain("No notice board hangs here.");
    expect(w.find("a[href]").attributes("href")).toBe("/notice-boards/new?at=inn%201");
  });
});
