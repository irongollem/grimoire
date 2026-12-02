import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";


const mobile = vi.hoisted(() => ({ value: true }));
vi.mock("@/composables/useBreakpoint", async () => {
  const { computed } = await import("vue");
  return { useIsMobile: () => computed(() => mobile.value) };
});
vi.mock("@/composables/useHotkeys", () => ({ useHotkeys: () => ({}) }));

import LevelMoment from "./LevelMoment.vue";

const moment = { memberId: "m1", name: "Nessa Quill", level: 5 };
const modal = { props: ["size", "panelClass", "open"], template: "<div :data-size='size' :data-panel='panelClass'><slot /></div>" };
const mountIt = () =>
  mount(LevelMoment, {
    props: { moment },
    global: { stubs: { AppModal: modal, RouterLink: RouterLinkStub, AppButton: { props: ["label", "to"], template: "<button v-bind='$attrs' :data-to='JSON.stringify(to)'>{{ label }}</button>" } } },
  });

describe("LevelMoment", () => {
  // Bug caught: the copy drifted from frame Level (title, number, name, sentence, two buttons).
  it("says what the frame says", () => {
    const text = mountIt().text();
    for (const words of ["You've gained a level", "5", "Nessa Quill", "A fifth level is yours to spend.", "Choose what it brings", "Later"]) expect(text).toContain(words);
  });

  // Bug caught: a phone got a dialog, or a laptop got a full screen.
  it("is full screen on a phone and a dialog on a wider screen", () => {
    mobile.value = true;
    expect(mountIt().get("[data-size]").attributes("data-size")).toBe("full");
    mobile.value = false;
    expect(mountIt().get("[data-size]").attributes("data-size")).toBe("sm");
    mobile.value = true;
  });

  // Bug caught: the note under Later appeared in the dialog frame, which has none.
  it("shows 'It waits on your character sheet.' on a phone only", () => {
    mobile.value = true;
    expect(mountIt().text()).toContain("It waits on your character sheet.");
    mobile.value = false;
    expect(mountIt().text()).not.toContain("It waits on your character sheet.");
    mobile.value = true;
  });

  // Bug caught: the button went to the wizard of whichever character was active, not the one that gained the level.
  it("takes the player to the wizard for this character", () => {
    expect(JSON.parse(mountIt().get("[data-testid=level-choose]").attributes("data-to")!)).toEqual({ name: "play-character-levelup", query: { memberId: "m1" } });
  });

  // Bug caught: Later stored something or did not close the moment.
  it("closes on Later and on choosing", async () => {
    const w = mountIt();
    await w.get("[data-testid=level-later]").trigger("click");
    await w.get("[data-testid=level-choose]").trigger("click");
    expect(w.emitted("later")).toHaveLength(1);
    expect(w.emitted("choose")).toHaveLength(1);
  });
});
