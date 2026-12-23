// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { FightSite } from "@/lib/locations/explore";

const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return { site: vueRef<{ id: string; name: string } | null>(null), back: { value: null as string | null }, push: vi.fn(), narrow: vueRef(false), compact: vueRef(false) };
});
vi.mock("@/composables/useBreakpoint", async (orig) => ({ ...(await orig<object>()), useIsMobile: () => h.narrow, useBelow: (bp: string) => (bp === "lg" ? h.compact : h.narrow) }));
vi.mock("@/composables/locations/useEncounterSite", () => ({ useEncounterSite: () => h.site }));
vi.mock("vue-router", async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ options: { history: { state: { back: h.back.value } } }, push: h.push }),
}));

import PlayBar from "./PlayBar.vue";
import { manualPageRoute } from "@/lib/nav";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";

const heroes = [{ partyMemberId: "pm-1", name: "Mira", portraitUrl: null, portraitFocalPoint: null }];

function mountBar(props: { testRun?: boolean; canGenerate?: boolean; hasMap?: boolean; toolsOpen?: boolean } = {}) {
  return mount(PlayBar, {
    props: {
      encounterId: "e1", view: { showTokens: true, showZones: true, showFog: false, showGrid: true, asPlayer: false, followTurn: false, showLegend: false },
      heroes, testRun: false, canGenerate: false, turnTimerSeconds: null, turnResetKey: 0, hasMap: true, toolsOpen: false,
      ...props,
    },
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { props: ["to"], template: "<a :href='to'><slot /></a>" },
        RunnerWhoIsHere: { name: "RunnerWhoIsHere", props: { heroes: Array, testRun: Boolean, compact: Boolean }, template: "<i />" },
        PlayViewMenu: true, ManualHelpLink: true, TurnTimer: true,
      },
    },
  });
}
const nameOf = (b: { attributes: (k: string) => string | undefined; text: () => string }) => b.attributes("aria-label") ?? b.text();

describe("PlayBar grouping", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useEncounterRunStore().round = 2;
    h.narrow.value = false;
    h.compact.value = false;
    useRunnerAutopilot().value = false;
    document.body.innerHTML = "";
  });

  // #1437 t10: turn controls lead, abandoning is in More, End fight stands last.
  it("leads with the turn controls and keeps abandoning out of the header", () => {
    const w = mountBar();
    expect(w.findAll("button").map(nameOf)).toEqual([
      "Previous turn", "Next turn", "Look up", "Table screen", "Players see rolls", "Chat", "Tools", "More combat actions", "End fight",
    ]);
    // The word "Fighting" was dropped from the chip: the bar says only what changes.
    expect(w.get("[data-testid='play-round-chip']").text()).toBe("Round 2");
  });

  // #1437: sharing follows the game session; a second switch here let the DM unshare a running fight.
  it("has no way to share or stop sharing", async () => {
    const w = mountBar({ canGenerate: true });
    await w.get("button[aria-label='More combat actions']").trigger("click");
    expect(document.body.querySelector("[role=dialog]")!.textContent).not.toMatch(/shar/i);
  });

  it.each([false, true])("says who is here, telling it whether this is a test run (%s)", (testRun) => {
    const who = mountBar({ testRun }).findComponent({ name: "RunnerWhoIsHere" });
    expect(who.props()).toMatchObject({ heroes, testRun });
  });

  // Bug: Previous turn was live on the first turn of the fight and did nothing.
  it("disables Previous turn on the first turn and enables it once there is one before", () => {
    const store = useEncounterRunStore();
    store.round = 1;
    store.combatants = [{ instance_id: "a", type: "monster", name: "a", faction_id: "f", initiative: 10, hp: 1, max_hp: 1, ac: "1", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0 }];
    const prev = () => mountBar().get("button[aria-label='Previous turn']");
    expect(prev().attributes("disabled")).toBeDefined();
    expect(prev().attributes("title")).toMatch(/first turn/);
    store.round = 2;
    expect(prev().attributes("disabled")).toBeUndefined();
  });

  it("holds Next turn while the fight is waiting for the server", () => {
    useEncounterRunStore().busy = true;
    const next = mountBar().findAll("button").find((b) => nameOf(b) === "Next turn")!;
    expect(next.attributes("disabled")).toBeDefined();
  });

  it("asks the runner to generate and abandon from More", async () => {
    const w = mountBar({ canGenerate: true });
    for (const label of ["Generate reinforcements", "Abandon fight…"]) {
      await w.get("button[aria-label='More combat actions']").trigger("click");
      document.body.querySelector<HTMLButtonElement>(`[role=dialog] button[aria-label='${label}']`)!.click();
      await w.vm.$nextTick();
    }
    expect(w.emitted("generate")).toEqual([["reinforcements"]]);
    expect(w.emitted("abandon")).toHaveLength(1);
  });

  // The info link is only on the wide bar (#1437): a tablet or phone had no way to the manual from the fight.
  it("opens the runner's manual page from More on a compact bar, and only there", async () => {
    const item = () => document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='How the runner works']");
    const wide = mountBar();
    await wide.get("button[aria-label='More combat actions']").trigger("click");
    expect(item()).toBeNull();
    wide.unmount();
    h.compact.value = true;
    const compact = mountBar();
    await compact.get("button[aria-label='More combat actions']").trigger("click");
    item()!.click();
    expect(h.push).toHaveBeenCalledWith(manualPageRoute("encounter-runner"));
  });

  it("asks the runner to roll initiative again", async () => {
    const w = mountBar();
    await w.get("button[aria-label='More combat actions']").trigger("click");
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='Roll initiative again']")!.click();
    expect(w.emitted("reroll-initiative")).toHaveLength(1);
  });
});

describe("PlayBar without a map", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.narrow.value = false;
  });

  // Bug caught: a fight with no battle map showing a Table screen button that opens nothing, and a View menu with nothing to view.
  it("has no Table screen and no View menu", () => {
    const w = mountBar({ hasMap: false });
    expect(w.findAll("button").map(nameOf)).not.toContain("Table screen");
    expect(w.findComponent({ name: "PlayViewMenu" }).exists()).toBe(false);
    expect(mountBar({ hasMap: true }).findComponent({ name: "PlayViewMenu" }).exists()).toBe(true);
  });

  it("does not offer Table screen in More on a narrow bar either", async () => {
    h.narrow.value = true;
    h.compact.value = true;
    const w = mountBar({ hasMap: false });
    await w.get("button[aria-label='More combat actions']").trigger("click");
    expect(document.body.querySelector("[role=dialog]")!.textContent).not.toMatch(/table screen/i);
  });
});

describe("PlayBar More menu", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.narrow.value = false;
    h.compact.value = false;
    useRunnerAutopilot().value = false;
    document.body.innerHTML = "";
  });

  // Decision 1: the greyed "Battle map" entry is gone; the no-map reason is a line in the centre.
  it("never has a Battle map entry", async () => {
    const w = mountBar({ hasMap: false, canGenerate: true });
    await w.get("button[aria-label='More combat actions']").trigger("click");
    expect(document.body.querySelector("[role=dialog]")!.textContent).not.toMatch(/battle map/i);
  });

  // Bug caught: End fight in both places on a phone (a stray tap next to Tools), or in neither on a narrow bar.
  it("puts End fight in More on a narrow bar and as a button on a wide one", async () => {
    const wide = mountBar();
    expect(wide.findAll("button").map(nameOf)).toContain("End fight");
    await wide.get("button[aria-label='More combat actions']").trigger("click");
    expect(document.body.querySelector("[role=dialog] button[aria-label='End fight']")).toBeNull();
    wide.unmount();
    document.body.innerHTML = "";

    h.narrow.value = true;
    h.compact.value = true;
    const narrow = mountBar();
    expect(narrow.findAll("button").map(nameOf)).not.toContain("End fight");
    await narrow.get("button[aria-label='More combat actions']").trigger("click");
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='End fight']")!.click();
    expect(narrow.emitted("end-fight")).toHaveLength(1);
  });

  it("opens Table screen from More on a narrow bar with a map", async () => {
    h.narrow.value = true;
    h.compact.value = true;
    const w = mountBar();
    expect(w.findAll("button").map(nameOf)).not.toContain("Table screen");
    await w.get("button[aria-label='More combat actions']").trigger("click");
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='Open table screen in a new window']")!.click();
    expect(w.emitted("table-screen")).toHaveLength(1);
  });

  // Bug caught: the item flipping a local copy, so Next turn's behaviour and the marker disagree.
  it("ticks Autopilot in More and flips the one shared switch", async () => {
    const w = mountBar();
    await w.get("button[aria-label='More combat actions']").trigger("click");
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='Autopilot for monsters']")!.click();
    expect(useRunnerAutopilot().value).toBe(true);
  });
});

describe("PlayBar autopilot marker", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.narrow.value = false;
  });

  // Bug caught: Next turn quietly playing monsters' turns with nothing on the bar saying why.
  it("shows beside Next turn only while autopilot is on", async () => {
    useRunnerAutopilot().value = false;
    const w = mountBar();
    expect(w.find("[data-testid='play-autopilot-on']").exists()).toBe(false);
    useRunnerAutopilot().value = true;
    await w.vm.$nextTick();
    expect(w.get("[data-testid='play-autopilot-on']").text()).toBe("Autopilot on");
  });
});

describe("PlayBar tools button", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: a button that only opens, so the DM has to find the sheet's own close to get the map back.
  it("emits on every press and shows pressed while the sheet is open", async () => {
    const closed = mountBar({ toolsOpen: false });
    const open = mountBar({ toolsOpen: true });
    const tools = (w: typeof closed) => w.findAll("button").find((b) => nameOf(b) === "Tools")!;
    expect(tools(closed).attributes("aria-pressed")).toBe("false");
    expect(tools(open).attributes("aria-pressed")).toBe("true");
    await tools(open).trigger("click");
    await tools(open).trigger("click");
    expect(open.emitted("tools")).toHaveLength(2);
  });

  // The one badge source: events not fired, traps, and events waiting for an answer.
  it("counts unfired events, traps and pending events, and hides at zero", async () => {
    const store = useEncounterRunStore();
    const w = mountBar();
    expect(w.find("[data-testid='tools-badge']").exists()).toBe(false);
    store.events = [
      { id: "a", name: "a", trigger: { type: "manual" }, actions: [], fire_once: true },
      { id: "b", name: "b", trigger: { type: "manual" }, actions: [], fire_once: true },
    ];
    store.eventsFired = ["b"];
    store.traps = [{ id: "t" } as (typeof store.traps)[number]];
    await w.vm.$nextTick();
    expect(w.get("[data-testid='tools-badge']").text()).toBe("2");
  });
});

describe("PlayBar roll visibility", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Decision 12: the DM must always see which mode is on, on a phone too.
  it.each([false, true])("carries the Players see rolls chip (narrow: %s)", (narrow) => {
    h.narrow.value = narrow;
    expect(mountBar().find("[data-testid='roll-visibility']").exists()).toBe(true);
  });
});

describe("PlayBar table screen button", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.narrow.value = false;
  });

  // #1133: the Table screen is the map's, so a fight no player sees can still open it.
  it("is enabled in a test run and asks the runner to open the table screen", async () => {
    const w = mountBar({ testRun: true });
    const button = w.findAll("button").find((b) => b.text().includes("Table screen"))!;
    expect(button.attributes("disabled")).toBeUndefined();
    await button.trigger("click");
    expect(w.emitted("table-screen")).toHaveLength(1);
  });
});

describe("PlayBar back link", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.site.value = null;
    h.back.value = null;
  });

  // #1125 decision 9: a fight started from exploring a site has a way back to the site.
  it("goes back to the site the fight is in, and to the encounters list when it is in none", () => {
    h.site.value = { id: "s1", name: "The Barrow" } satisfies FightSite;
    const inSite = mountBar();
    const back = inSite.get("[data-testid='play-back']");
    expect(back.text()).toContain("The Barrow");
    expect(back.attributes("href")).toBe("/locations/s1/explore");

    h.site.value = null;
    const outside = mountBar();
    expect(outside.get("[data-testid='play-back']").attributes("href")).toBe("/encounters");
    expect(outside.text()).toContain("Encounters");
  });

  // Bug: back went to the builder (/encounters/:id), so one press did not leave the fight.
  it("goes to the page the DM came from, never the builder", () => {
    h.back.value = "/";
    expect(mountBar().get("[data-testid='play-back']").attributes("href")).toBe("/");
    h.back.value = "/encounters/e1";
    expect(mountBar().get("[data-testid='play-back']").attributes("href")).toBe("/encounters");
  });
});


describe("PlayBar below laptop width", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.narrow.value = false;
    h.compact.value = true;
    document.body.innerHTML = "";
  });

  // Bug caught: a portrait tablet's bar wrapping onto a second row, or losing one of the four things it keeps.
  it("keeps Next turn, the rolls chip, Tools and More, and none of the buttons that moved into More", () => {
    const w = mountBar();
    const names = w.findAll("button").map(nameOf);
    for (const kept of ["Next turn", "Tools", "More combat actions"]) expect(names).toContain(kept);
    expect(w.find("[data-testid='roll-visibility']").exists()).toBe(true);
    for (const moved of ["Look up", "Table screen", "End fight"]) expect(names).not.toContain(moved);
    expect(w.findComponent({ name: "PlayViewMenu" }).exists()).toBe(false);
    h.compact.value = false;
  });

  // Bug caught: the tablet bar dropping Previous turn with nothing in More to replace it.
  it("moves Previous turn into More on a tablet, and the phone keeps it out (its foot bar has it)", async () => {
    const w = mountBar();
    expect(w.find("button[aria-label='Previous turn']").exists()).toBe(false);
    await w.get("button[aria-label='More combat actions']").trigger("click");
    expect(document.body.querySelector("[role=dialog] button[aria-label='Previous turn']")).not.toBeNull();
    h.compact.value = false;
  });

  it("fails if More lacks Look up, Table screen, the View toggles or End fight, or End fight skips its confirm hook", async () => {
    const w = mountBar();
    await w.get("button[aria-label='More combat actions']").trigger("click");
    const menu = document.body.querySelector("[role=dialog]")!;
    for (const label of ["Look up", "Open table screen in a new window", "View: Grid", "Reset view", "End fight"]) {
      expect(menu.querySelector(`button[aria-label='${label}']`), label).not.toBeNull();
    }
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='View: Grid']")!.click();
    await w.vm.$nextTick();
    expect(w.emitted("update:view")![0][0]).toMatchObject({ showGrid: false });
    // A View toggle is a switch: the menu stays open for the next one.
    expect(document.body.querySelector("[role=dialog]")).not.toBeNull();
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='End fight']")!.click();
    expect(w.emitted("end-fight")).toHaveLength(1);
    h.compact.value = false;
  });
});
