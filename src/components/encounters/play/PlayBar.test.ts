// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { FightSite } from "@/lib/locations/explore";

const h = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return { site: vueRef<{ id: string; name: string } | null>(null) };
});
vi.mock("@/composables/locations/useEncounterSite", () => ({ useEncounterSite: () => h.site }));

import PlayBar from "./PlayBar.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useAppUiStore } from "@/stores/ui/app";

function mountBar(props: { isLive?: boolean; canGoLive?: boolean; canGenerate?: boolean } = {}) {
  return mount(PlayBar, {
    props: {
      encounterId: "e1", view: { showTokens: true, showZones: true, showFog: false, showGrid: true, asPlayer: false, followTurn: false, showLegend: false },
      isLive: false, goingLive: false, canGoLive: false, canGenerate: false, turnTimerSeconds: null, turnResetKey: 0,
      ...props,
    },
    attachTo: document.body,
    global: {
      stubs: {
        RouterLink: { props: ["to"], template: "<a :href='to'><slot /></a>" },
        StartFightButton: { template: "<button>Start fight</button>" },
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
    useAppUiStore().sessionRunning = true;
    document.body.innerHTML = "";
  });

  // #1437 t10: turn controls lead, sharing and abandoning are in More, End fight stands last.
  it("leads with the turn controls and keeps sharing and abandoning out of the header", () => {
    const w = mountBar({ isLive: true, canGoLive: true });
    expect(w.findAll("button").map(nameOf)).toEqual([
      "Previous turn", "Next turn", "Table screen", "Tools", "More combat actions", "End fight",
    ]);
    expect(w.get("[data-testid='play-round-chip']").text()).toContain("Round 2");
    expect(w.get(".go-live-btn.live-active").text()).toContain("Live");
  });

  it("offers Start fight and no turn controls before round 1", () => {
    useEncounterRunStore().round = 0;
    const names = mountBar().findAll("button").map(nameOf);
    expect(names).toContain("Start fight");
    expect(names).not.toContain("Next turn");
  });

  it("holds Next turn while the fight is waiting for the server", () => {
    useEncounterRunStore().busy = true;
    const next = mountBar().findAll("button").find((b) => nameOf(b) === "Next turn")!;
    expect(next.attributes("disabled")).toBeDefined();
  });

  it("asks the runner to share, generate and abandon from More", async () => {
    const w = mountBar({ canGoLive: true, canGenerate: true });
    for (const label of ["Share with players", "Generate reinforcements", "Abandon fight…"]) {
      await w.get("button[aria-label='More combat actions']").trigger("click");
      document.body.querySelector<HTMLButtonElement>(`[role=dialog] button[aria-label='${label}']`)!.click();
      await w.vm.$nextTick();
    }
    expect(w.emitted("go-live")).toHaveLength(1);
    expect(w.emitted("generate")).toEqual([["reinforcements"]]);
    expect(w.emitted("abandon")).toHaveLength(1);
  });

  it("asks the runner to roll initiative again once the fight has started", async () => {
    useEncounterRunStore().started = true;
    const w = mountBar();
    await w.get("button[aria-label='More combat actions']").trigger("click");
    document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label='Roll initiative again']")!.click();
    expect(w.emitted("reroll-initiative")).toHaveLength(1);
  });

  it("says in More that sharing starts the session when none runs", async () => {
    useAppUiStore().sessionRunning = false;
    const w = mountBar({ canGoLive: true });
    await w.get("button[aria-label='More combat actions']").trigger("click");
    expect(document.body.querySelector("[role=dialog] button[aria-label='Share with players (starts the session)']")).not.toBeNull();
  });
});

describe("PlayBar table screen button", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // #1133: the Table screen is the map's, so a fight that is not live yet can still open it.
  it("is enabled before the fight is live and asks the runner to open the table screen", async () => {
    const w = mountBar();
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
  });

  // #1125 decision 9: a fight started from exploring a site has a way back to the site.
  it("goes back to the site the fight is in, and to the encounters list when it is in none", () => {
    h.site.value = { id: "s1", name: "The Barrow" } satisfies FightSite;
    const inSite = mountBar();
    const back = inSite.get("[data-testid='play-back-to-site']");
    expect(back.text()).toContain("The Barrow");
    expect(back.attributes("href")).toBe("/locations/s1/explore");

    h.site.value = null;
    const outside = mountBar();
    expect(outside.find("[data-testid='play-back-to-site']").exists()).toBe(false);
    expect(outside.text()).toContain("Encounters");
  });
});

