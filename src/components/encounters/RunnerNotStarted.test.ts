// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { DEFAULT_FACTIONS, type RunCombatant } from "@/types/encounter.types";

const h = await vi.hoisted(async () => {
  const { reactive, ref } = await import("vue");
  return {
    route: reactive({ query: {} as Record<string, string> }),
    push: vi.fn(),
    replace: vi.fn(),
    ensureSession: vi.fn(),
    target: reactive({ ready: true, options: { number: 4 } as Record<string, unknown> }),
    heroes: ref<ReadonlySet<string> | undefined>(new Set(["pm-1"])),
    info: vi.fn(),
    order: [] as string[],
  };
});
vi.mock("vue-router", async (orig) => ({
  ...(await orig<typeof import("vue-router")>()),
  useRoute: () => h.route,
  useRouter: () => ({ push: h.push, replace: h.replace }),
}));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ ensureCampaignSession: h.ensureSession }));
vi.mock("@/composables/sessions/useSessionStartTarget", () => ({ useSessionStartTarget: () => h.target }));
vi.mock("@/composables/encounters/useHeroesWhoRoll", () => ({ useHeroesWhoRoll: () => h.heroes }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: h.info, error: vi.fn() }) }));

import RunnerNotStarted from "./RunnerNotStarted.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useCampaignStore } from "@/stores/campaign";

const send = vi.fn();
const roll = vi.fn();

function combatant(id: string, over: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "enemy", initiative: null, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...over,
  };
}

enableAutoUnmount(afterEach);

const store = () => useEncounterRunStore();
const initiativeOf = (id: string) => store().combatants.find((c) => c.instance_id === id)!.initiative;

const stubs = {
  StartFightSheet: { name: "StartFightSheet", props: ["open", "encounterName", "pref"], emits: ["close", "confirm"], template: "<div />" },
};

async function open(query: Record<string, string> = {}, ready = true) {
  h.route.query = query;
  const w = mount(RunnerNotStarted, { props: { encounterId: "enc1", encounterName: "Ambush", ready, send }, global: { stubs } });
  await flushPromises();
  return w;
}
const sheet = (w: Awaited<ReturnType<typeof open>>) => w.findComponent({ name: "StartFightSheet" });
const retry = async (w: Awaited<ReturnType<typeof open>>) => {
  await w.findAll("button").find((b) => b.text() === "Try again")!.trigger("click");
  await flushPromises();
};

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  for (const fn of [h.push, h.replace, h.ensureSession, h.info, send, roll]) fn.mockReset();
  h.order.length = 0;
  h.target.ready = true;
  h.heroes.value = new Set(["pm-1"]);
  h.ensureSession.mockImplementation(async () => {
    h.order.push("session");
    return { id: "session-1", started: true };
  });
  roll.mockImplementation(async (c: RunCombatant) => {
    h.order.push(`roll ${c.instance_id}`);
    return 14;
  });
  send.mockImplementation(async () => {
    h.order.push("start");
  });
  useCampaignStore().activeCampaignId = "camp-1";
  store().encounterId = "enc1";
  store().factions = DEFAULT_FACTIONS;
  store().combatants = [combatant("pc", { type: "player", faction_id: "players", party_member_id: "pm-1" }), combatant("orc")];
  store().setInitiativeRoller(roll);
});

afterEach(() => vi.useRealTimers());

describe("RunnerNotStarted", () => {
  // Bug caught: the fight starting before there is a session to share it in, or before the rolls are on it.
  it("starts the session, then rolls the blanks, then sends start, leaving a hero to their player", async () => {
    await open({ start: "players", keep: "x" });
    expect(h.order).toEqual(["session", "roll orc", "start"]);
    expect(h.ensureSession).toHaveBeenCalledWith("camp-1", { number: 4 });
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: "start", sessionId: "session-1", surprised: [] });
    expect(initiativeOf("pc")).toBeNull();
    expect(h.replace).toHaveBeenCalledWith({ query: { keep: "x" } });
  });

  // Bug caught: a plain /run (Restart, a reload) starting a fight nobody asked to start.
  it("shows the sheet and does nothing without ?start=", async () => {
    const w = await open();
    expect(sheet(w).props("open")).toBe(true);
    expect(h.order).toEqual([]);
    expect(h.replace).not.toHaveBeenCalled();
  });

  // Bug caught: a test run starting a session, which would announce it and show players the fight.
  it("starts no session for a test run and sends no session id", async () => {
    await open({ start: "dm", test: "1" });
    expect(h.ensureSession).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: "start", sessionId: null, surprised: [] });
    expect(h.replace).toHaveBeenCalledWith({ query: {} });
  });

  it("starts from the sheet's answer", async () => {
    const w = await open();
    sheet(w).vm.$emit("confirm", { heroes: "dm", surprised: ["enemies"] });
    await flushPromises();
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: "start", sessionId: "session-1", surprised: ["enemies"] });
    expect(initiativeOf("pc")).toBe(14);
  });

  it("goes back to the encounter when the sheet is cancelled", async () => {
    const w = await open();
    sheet(w).vm.$emit("close");
    expect(h.push).toHaveBeenCalledWith("/encounters/enc1");
    expect(h.order).toEqual([]);
  });

  // Bug caught: a fight started unshared, or dice asked for, after the session could not be started.
  it("starts nothing when the session fails, and Try again starts it", async () => {
    h.ensureSession.mockRejectedValueOnce(new Error("down"));
    const w = await open({ start: "dm" });
    expect(roll).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(w.get("[role=alert]").text()).toContain("Couldn't start the fight. down");
    expect(sheet(w).props("open")).toBe(false);
    await retry(w);
    expect(send).toHaveBeenCalledTimes(1);
  });

  // Bug caught: physical dice asked for a second time after the server refused the start.
  it("keeps what was rolled when the start fails and is retried", async () => {
    send.mockRejectedValueOnce(new Error("down"));
    const w = await open({ start: "dm" });
    await retry(w);
    expect(roll).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  // SRD 5.2 "Surprise": "Disadvantage on the Initiative roll". The server marks only as it starts, after the roll.
  it("rolls the surprised side as surprised", async () => {
    await open({ start: "dm", surprised: "enemies" });
    expect(roll.mock.calls.map(([c]) => [c.instance_id, !!c.surprised])).toEqual([["pc", false], ["orc", true]]);
    expect(send).toHaveBeenCalledWith({ type: "start", sessionId: "session-1", surprised: ["enemies"] });
  });

  // Bug caught: a half-read session log starting a second session on a planned evening.
  it("waits for the session log before starting a session", async () => {
    h.target.ready = false;
    await open({ start: "dm" });
    expect(h.order).toEqual([]);
    h.target.ready = true;
    await flushPromises();
    expect(h.order[0]).toBe("session");
  });

  it("waits for the party before doing anything", async () => {
    const w = await open({ start: "dm" }, false);
    expect(h.order).toEqual([]);
    await w.setProps({ ready: true });
    await flushPromises();
    expect(send).toHaveBeenCalledTimes(1);
  });

  // Bug caught: a presence channel that never syncs leaving the fight unstartable.
  it("rolls for the heroes itself, and says so, when who is online never arrives", async () => {
    vi.useFakeTimers();
    h.heroes.value = undefined;
    await open({ start: "players" });
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(initiativeOf("pc")).toBe(14);
    expect(send).toHaveBeenCalledTimes(1);
    expect(h.info).toHaveBeenCalledWith(expect.stringContaining("you roll for every hero"));
  });

  // Bug caught: leaving while a prompt is open still starting the fight, and sharing it.
  it("sends no start once the DM has left", async () => {
    let answer: (total: number) => void = () => {};
    roll.mockImplementation(() => new Promise<number>((resolve) => (answer = resolve)));
    // One creature, so the answered prompt is the last thing between here and the start.
    store().combatants = [combatant("orc")];
    const w = await open({ start: "dm" });
    w.unmount();
    answer(12);
    await flushPromises();
    expect(send).not.toHaveBeenCalled();
  });
});
