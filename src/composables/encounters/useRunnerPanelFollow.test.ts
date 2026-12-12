import { describe, expect, it } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import { useRunnerPanelFollow } from "./useRunnerPanelFollow";

function setup(follow: boolean) {
  const activeId = ref<string | null>("a");
  const ids = ref(["a", "b", "c"]);
  const api = effectScope().run(() =>
    useRunnerPanelFollow({ activeId: () => activeId.value, presentIds: () => ids.value, follow: () => follow }),
  )!;
  return { activeId, ids, api };
}

describe("useRunnerPanelFollow", () => {
  it("fails if the panel does not move with the turn after a pick", async () => {
    const { activeId, api } = setup(true);
    api.selectedId.value = "c";
    expect(api.shownId.value).toBe("c");
    expect(api.status.value).toBe("picked");
    activeId.value = "b";
    await nextTick();
    expect(api.shownId.value).toBe("b");
    expect(api.status.value).toBe("follows");
  });

  it("fails if a pin is lost when the turn moves", async () => {
    const { activeId, api } = setup(true);
    api.togglePin();
    activeId.value = "b";
    await nextTick();
    expect(api.shownId.value).toBe("a");
    expect(api.pinned.value).toBe(true);
  });

  it("fails if a creature that left the fight stays on show", async () => {
    const { ids, api } = setup(true);
    api.selectedId.value = "c";
    api.togglePin();
    ids.value = ["a", "b"];
    await nextTick();
    expect(api.shownId.value).toBe("a");
    expect(api.pinned.value).toBe(false);
  });

  it("fails if going back to the turn keeps the pin", () => {
    const { api } = setup(true);
    api.selectedId.value = "c";
    api.togglePin();
    api.backToTurn();
    expect(api.shownId.value).toBe("a");
    expect(api.pinned.value).toBe(false);
  });

  it("fails if the phone (follow false) loses its open sheet when the turn moves", async () => {
    const { activeId, api } = setup(false);
    expect(api.shownId.value).toBeNull();
    api.selectedId.value = "c";
    activeId.value = "b";
    await nextTick();
    expect(api.shownId.value).toBe("c");
    expect(api.status.value).toBeNull();
  });
});
