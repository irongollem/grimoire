// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PlayPlacementPrompt from "./PlayPlacementPrompt.vue";

const mounted: ReturnType<typeof mount>[] = [];
function mountPrompt(props: { count?: number; foes?: number; askKey?: string | null } = {}) {
  const w = mount(PlayPlacementPrompt, { props: { count: 3, foes: 2, askKey: "e1:start-1", ...props }, attachTo: document.body });
  mounted.push(w);
  return w;
}
const prompt = (w: ReturnType<typeof mountPrompt>) => w.find("[data-testid=play-placement-prompt]");
const press = (w: ReturnType<typeof mountPrompt>, label: string) => w.findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("PlayPlacementPrompt", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = "";
  });

  it("asks how many are not on the map", () => {
    expect(prompt(mountPrompt()).text()).toContain("3 not on the map yet");
  });

  // Bug caught: asking about a map where everyone is already seated, or before the fight is known.
  it("stays quiet with nobody unplaced or before the fight is known", () => {
    expect(prompt(mountPrompt({ count: 0 })).exists()).toBe(false);
    expect(prompt(mountPrompt({ askKey: null })).exists()).toBe(false);
  });

  // Bug caught: the question coming back on every turn (the roster list changes every turn).
  it("does not come back after Skip, on a turn change or a fresh mount", async () => {
    const w = mountPrompt();
    await press(w, "Skip");
    expect(prompt(w).exists()).toBe(false);
    await w.setProps({ count: 2 });
    expect(prompt(w).exists()).toBe(false);
    expect(prompt(mountPrompt()).exists()).toBe(false);
  });

  // Bug caught: a new fight inheriting the last one's answer.
  it("asks again for a new fight", async () => {
    const w = mountPrompt();
    await press(w, "Skip");
    await w.setProps({ askKey: "e1:start-2" });
    expect(prompt(w).exists()).toBe(true);
    expect(prompt(mountPrompt({ askKey: "e2:start-1" })).exists()).toBe(true);
  });

  it("Place them only dismisses; Place all dismisses and asks the map to seat the foes", async () => {
    const dismissed = mountPrompt();
    await press(dismissed, "Place them");
    expect(dismissed.emitted("place-all")).toBeUndefined();
    expect(prompt(dismissed).exists()).toBe(false);

    localStorage.clear();
    const all = mountPrompt({ askKey: "e9:start-1" });
    await press(all, "Place all");
    expect(all.emitted("place-all")).toHaveLength(1);
    expect(prompt(all).exists()).toBe(false);
  });

  // Bug caught: Place all offered when only heroes are unplaced, where it would do nothing.
  it("offers Place all only when there is a foe to seat", () => {
    const w = mountPrompt({ foes: 0 });
    expect(w.findAll("button").some((b) => b.text() === "Place all")).toBe(false);
  });
});
