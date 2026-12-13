// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount, type VueWrapper } from "@vue/test-utils";
import RunnerTopBar from "./RunnerTopBar.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";

const heroes = [{ partyMemberId: "pm-1", name: "Mira", portraitUrl: null, portraitFocalPoint: null }];
const baseProps = {
  encounterId: "enc1",
  heroes,
  testRun: false,
  canGenerate: false,
  turnTimerSeconds: null,
  turnResetKey: "k",
  battleMapReason: "The linked location has no map",
  autopilot: false,
};
const stubs = {
  RouterLink: { props: ["to"], template: "<a :href='to'><slot /></a>" },
  RunnerWhoIsHere: { name: "RunnerWhoIsHere", props: { heroes: Array, testRun: Boolean, compact: Boolean }, template: "<i />" },
  ManualHelpLink: true,
  TurnTimer: true,
};

function mountBar(props: Partial<typeof baseProps> = {}) {
  return mount(RunnerTopBar, { props: { ...baseProps, ...props }, global: { stubs }, attachTo: document.body });
}
const headerButtons = (w: VueWrapper) => w.findAll("button").map((b) => b.attributes("aria-label") ?? b.text());
const button = (w: VueWrapper, name: string) =>
  w.findAll("button").find((b) => (b.attributes("aria-label") ?? b.text()) === name);
async function pick(w: VueWrapper, label: string) {
  await button(w, "More combat actions")!.trigger("click");
  document.body.querySelector<HTMLButtonElement>(`[role=dialog] button[aria-label='${label}']`)!.click();
  await w.vm.$nextTick();
}

describe("RunnerTopBar", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useEncounterRunStore().round = 2;
    document.body.innerHTML = "";
  });

  // #1437 t10: the rare and destructive actions crowded the turn controls.
  it("keeps Abandon and Battle map out of the header, with End Combat last", () => {
    expect(headerButtons(mountBar())).toEqual([
      "Previous turn",
      "Next Turn",
      "More combat actions",
      "End Combat",
    ]);
  });

  // #1437: sharing follows the game session; a second switch here let the DM unshare a running fight.
  it("has no way to share or stop sharing", async () => {
    const w = mountBar({ canGenerate: true });
    await button(w, "More combat actions")!.trigger("click");
    expect(document.body.querySelector("[role=dialog]")!.textContent).not.toMatch(/shar/i);
  });

  it.each([false, true])("says who is here, telling it whether this is a test run (%s)", (testRun) => {
    const who = mountBar({ testRun }).findComponent({ name: "RunnerWhoIsHere" });
    expect(who.props()).toMatchObject({ heroes, testRun });
  });

  it("holds the turn controls while the fight is waiting for the server", () => {
    useEncounterRunStore().busy = true;
    const w = mountBar();
    expect(button(w, "Next Turn")!.attributes("disabled")).toBeDefined();
    expect(button(w, "Previous turn")!.attributes("disabled")).toBeDefined();
  });

  // Bug: autopilot, only ticked inside More, ran every creature's turn with nothing on screen saying so.
  it("says Autopilot is on only while it is", () => {
    expect(mountBar({ autopilot: false }).find("[data-testid=runner-autopilot-on]").exists()).toBe(false);
    expect(mountBar({ autopilot: true }).get("[data-testid=runner-autopilot-on]").text()).toBe("Autopilot on");
  });

  it("turns autopilot on and off from More", async () => {
    const off = mountBar({ autopilot: false });
    await pick(off, "Autopilot for monsters");
    expect(off.emitted("update:autopilot")).toEqual([[true]]);
    off.unmount();
    const on = mountBar({ autopilot: true });
    await pick(on, "Autopilot for monsters");
    expect(on.emitted("update:autopilot")).toEqual([[false]]);
  });

  it("asks the runner to roll initiative again", async () => {
    const w = mountBar();
    await pick(w, "Roll initiative again");
    expect(w.emitted("reroll-initiative")).toHaveLength(1);
  });

  it("asks the runner to generate, abandon and end", async () => {
    const w = mountBar({ canGenerate: true });
    await pick(w, "Generate reinforcements");
    await pick(w, "Generate a complication");
    await pick(w, "Abandon fight…");
    await button(w, "End Combat")!.trigger("click");
    expect(w.emitted("generate")).toEqual([["reinforcements"], ["complication"]]);
    expect(w.emitted("abandon")).toHaveLength(1);
    expect(w.emitted("end-fight")).toHaveLength(1);
  });
});
