// @vitest-environment happy-dom
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/composables/campaign/useTableAccess", () => ({ useTableAccess: () => ({ open: { value: false } }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "editor" } }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ dmMode: "play" }) }));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => true }) }));
vi.mock("@/composables/rules/useOptionalRules", async (original) => ({
  ...(await original<typeof import("@/composables/rules/useOptionalRules")>()),
  useOptionalRules: () => ({ data: { value: [] } }),
}));
vi.mock("@/composables/simulacrum/useSimulacrumConfig", () => ({ useSimulacrumConfig: () => ({ mode: { value: "hidden" } }) }));
vi.mock("@/composables/useBreakpoint", () => ({ useAbove: () => ({ value: false }), useIsTouch: () => ({ value: false }) }));

import DmBarEditor from "./DmBarEditor.vue";

enableAutoUnmount(afterEach);

describe("DmBarEditor", () => {
  const body = () => new DOMWrapper(document.body);
  const labels = () => body().findAll("ol li .flex-1").map((row) => row.text());

  // Bug caught: "To bar" drops the page somewhere off the bar, or the editor opens on the other mode's list.
  it("opens on the current mode and moves a page into the last bar slot", async () => {
    mount(DmBarEditor, { props: { open: true }, attachTo: document.body });
    await flushPromises();
    expect(labels().slice(0, 4)).toEqual(["Dashboard", "Party", "Encounters", "NPCs"]);
    await body().get('[aria-label="Move NPCs to the bar"]').trigger("click");
    expect(labels().slice(0, 4)).toEqual(["Dashboard", "Party", "NPCs", "Encounters"]);
  });

  // Bug caught: the "To bar" button goes away with the move and focus drops to the page.
  it("keeps focus on the row it moved to the bar", async () => {
    mount(DmBarEditor, { props: { open: true }, attachTo: document.body });
    await flushPromises();
    await body().get('[aria-label="Move Quests to the bar"]').trigger("click");
    await flushPromises();
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Reorder Quests/);
  });

  // Bug caught: the sheet is hidden from md up, so a touch tablet (which has the bar) cannot see it.
  it("stays visible wherever the bar is", async () => {
    mount(DmBarEditor, { props: { open: true }, attachTo: document.body });
    await flushPromises();
    const dialog = body().get('[role="dialog"]');
    expect(dialog.classes()).toContain("sidenav:hidden");
    expect(dialog.classes()).not.toContain("md:hidden");
  });
});
