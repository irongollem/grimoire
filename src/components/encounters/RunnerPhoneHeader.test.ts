// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount, type VueWrapper } from "@vue/test-utils";
import type { EncounterEvent } from "@/types/encounter.types";
import type { TrapEntry } from "@/types/trap.types";

const push = vi.fn();
const back = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/composables/locations/useEncounterSite", () => ({ useEncounterSite: () => ({ value: null }) }));
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push, options: { history: { state: { back: back.value } } } }),
}));

import RunnerPhoneHeader from "./RunnerPhoneHeader.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";

const heroes = [{ partyMemberId: "pm-1", name: "Mira", portraitUrl: null, portraitFocalPoint: null }];
const baseProps = {
  encounterId: "enc1",
  heroes,
  testRun: false,
  canOpenBattleMap: true,
  turnTimerSeconds: null,
  turnResetKey: "k",
  canGenerate: false,
};
const stubs = { RouterLink: { template: "<a><slot /></a>" }, TurnTimer: true, RunnerWhoIsHere: { name: "RunnerWhoIsHere", props: { heroes: Array, testRun: Boolean, compact: Boolean }, template: "<i />" } };

function mountHeader(props: Partial<typeof baseProps> = {}) {
  return mount(RunnerPhoneHeader, { props: { ...baseProps, ...props }, global: { stubs }, attachTo: document.body });
}
async function openMenu(w: VueWrapper) {
  await w.find("[aria-label='More combat actions']").trigger("click");
}
const menuButton = (label: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent?.includes(label));

const event = (id: string): EncounterEvent => ({ id, name: id, trigger: { type: "manual" }, actions: [], fire_once: true });

describe("RunnerPhoneHeader", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useEncounterRunStore().round = 2;
    push.mockReset();
    document.body.innerHTML = "";
  });

  // Bug: "Back to builder" led to /encounters/:id, so leaving a running fight took two presses.
  it("goes back to where the DM came from and never to the builder", () => {
    const stub = { RouterLink: { props: ["to"], template: "<a :href='to'><slot /></a>" }, TurnTimer: true, RunnerWhoIsHere: true };
    const link = (b: string | null) => {
      back.value = b;
      return mount(RunnerPhoneHeader, { props: baseProps, global: { stubs: stub } }).get("a").attributes("href");
    };
    expect(link("/")).toBe("/");
    expect(link("/encounters/enc1")).toBe("/encounters");
    expect(link(null)).not.toBe("/encounters/enc1");
  });

  // #1133: the table screen is the map's own, so it opens in a fight no player sees too.
  it("offers the table screen in a test run", async () => {
    const w = mountHeader({ testRun: true });
    await openMenu(w);
    const entry = menuButton("Open table screen in a new window")!;
    expect(entry.disabled).toBe(false);
    entry.click();
    expect(w.emitted("table-screen")).toHaveLength(1);
  });

  // The old bar put End Combat one thumb-slip from Roll; on a phone it lives behind the menu.
  it("keeps End combat and Abandon out of the bar and last in the menu, behind a confirm-able emit", async () => {
    const w = mountHeader();
    expect(w.text()).not.toContain("End combat");
    expect(w.text()).not.toContain("Abandon");
    await openMenu(w);
    const labels = [...document.body.querySelectorAll("[role=dialog] button")].map((b) => b.textContent?.trim());
    expect(labels.slice(-2)).toEqual(["Abandon fight…", "End combat"]);
    menuButton("End combat")!.click();
    expect(w.emitted("end-combat")).toHaveLength(1);
    expect(w.emitted("abandon")).toBeUndefined();
  });

  // #1437: sharing follows the game session; a second switch here let the DM unshare a running fight.
  it("has no way to share or stop sharing", async () => {
    const w = mountHeader({ canGenerate: true });
    await openMenu(w);
    expect(document.body.querySelector("[role=dialog]")!.textContent).not.toMatch(/shar/i);
  });

  it.each([false, true])("says who is here by the count alone, telling it whether this is a test run (%s)", (testRun) => {
    const who = mountHeader({ testRun }).findComponent({ name: "RunnerWhoIsHere" });
    expect(who.props()).toMatchObject({ heroes, testRun, compact: true });
  });

  // The map is the List | Map switch, not a menu entry; with no battle map there is no second window either.
  it("offers no table screen when the encounter has no battle map", async () => {
    const w = mountHeader({ canOpenBattleMap: false });
    await openMenu(w);
    expect(menuButton("table screen")).toBeUndefined();
    expect(menuButton("Battle map")).toBeUndefined();
  });

  it("asks the runner to roll initiative again", async () => {
    const w = mountHeader();
    await openMenu(w);
    menuButton("Roll initiative again")!.click();
    expect(w.emitted("reroll-initiative")).toHaveLength(1);
  });

  // The generators left the tools sheet for this menu (30 Oct 2026); they run the
  // campaign's AI, so with it off they are not offered at all.
  it("offers the AI generators only when the campaign's AI is on, each asking for its own mode", async () => {
    const off = mountHeader({ canGenerate: false });
    await openMenu(off);
    expect(menuButton("Generate")).toBeUndefined();
    off.unmount();
    document.body.innerHTML = "";

    const on = mountHeader({ canGenerate: true });
    await openMenu(on);
    menuButton("Generate reinforcements")!.click();
    await openMenu(on);
    menuButton("Generate a complication")!.click();
    expect(on.emitted("generate")).toEqual([["reinforcements"], ["complication"]]);
  });

  it("opens the manual page from the menu", async () => {
    const w = mountHeader();
    await openMenu(w);
    menuButton("How the runner works")!.click();
    expect(push).toHaveBeenCalledWith({ path: "/rules", query: { tab: "manual", page: "encounter-runner" } });
  });

  it("badges Combat tools with unfired events plus traps, and shows nothing at zero", async () => {
    const store = useEncounterRunStore();
    const w = mountHeader();
    expect(w.find("[data-testid=tools-badge]").exists()).toBe(false);
    store.events = [event("e1"), event("e2"), event("e3")];
    store.eventsFired = ["e2"];
    store.traps = [{ id: "t1" } as TrapEntry];
    await w.vm.$nextTick();
    expect(w.find("[data-testid=tools-badge]").text()).toBe("3");
  });
});
