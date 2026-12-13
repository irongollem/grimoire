import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, nextTick, ref, watch } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { EncounterState, RunCombatant } from "@/types/encounter.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const session = vi.hoisted(() => ({ activeCampaignId: "campaign-1" as string | null, started: false }));
const rings = vi.hoisted(() => ({
  ring: [] as ((r: { campaignId: string; table: string }) => void)[],
  reconcile: [] as ((campaignId: string) => void)[],
}));

vi.mock("@/lib/supabase", () => ({
  supabase: fake.client,
  getCurrentUser: () => ({ id: "user-1" }),
}));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({
    get activeCampaignId() {
      return session.activeCampaignId;
    },
  }),
}));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  ensureCampaignSession: vi.fn(async () => ({ id: "session-1", started: session.started })),
}));
vi.mock("@/lib/campaignLiveSync/rings", () => ({
  onCampaignRing: (tables: string[], listener: (r: { campaignId: string; table: string }) => void) => {
    const hear = (r: { campaignId: string; table: string }) => {
      if (tables.includes(r.table)) listener(r);
    };
    rings.ring.push(hear);
    return () => {
      rings.ring.splice(rings.ring.indexOf(hear), 1);
    };
  },
  onCampaignReconcile: (listener: (campaignId: string) => void) => {
    rings.reconcile.push(listener);
    return () => {
      rings.reconcile.splice(rings.reconcile.indexOf(listener), 1);
    };
  },
}));

import { useFightEffectsStore } from "@/stores/fightEffects";
import { liveRevision, liveState, updateCombatantPosition, useEncounterLive, usePlayerEncounterLive } from "./useEncounterLive";

const tokenAt = (instance_id: string, position: { x: number; y: number } | null) =>
  ({ instance_id, position }) as Partial<RunCombatant> as RunCombatant;

const stateRow = (encounter_id: string, over: Record<string, unknown> = {}) => ({
  id: `state-${encounter_id}`,
  encounter_id,
  campaign_id: "campaign-1",
  is_running: true,
  current_round: 1,
  active_combatant_index: 0,
  combatants_live: [],
  events_fired: [],
  magical_darkness: [],
  ...over,
});

beforeEach(() => {
  fake.reset();
  session.activeCampaignId = "campaign-1";
  session.started = false;
  rings.ring.length = 0;
  rings.reconcile.length = 0;
  liveState.value = null;
});

// A roll reads what the fight's events do to the character from a store, which a test of the roll holds empty.
beforeEach(() => {
  setActivePinia(createPinia());
});

describe("useEncounterLive loading", () => {
  const calls = () => fake.calls.filter((c) => c.target === "encounter_state");

  // #833: an unsaved encounter has no id, and the call site used to paper over
  // that with `?? ""`, which reached PostgREST as an empty UUID and returned
  // 400 on every New Encounter.
  it("asks for nothing while the encounter has no id, yet marks loading finished so the view is not stuck", async () => {
    const { liveStateLoaded } = useEncounterLive(() => null);
    await nextTick();
    expect(calls()).toEqual([]);
    expect(liveStateLoaded.value).toBe(true);
  });

  it("loads the encounter's own row once a real id arrives, and not another encounter's", async () => {
    fake.seed("encounter_state", [stateRow("encounter-2", { current_round: 9 }), stateRow("encounter-1", { current_round: 3 })]);
    const id = ref<string | null>(null);
    useEncounterLive(() => id.value);
    await nextTick();
    expect(calls()).toEqual([]);

    id.value = "encounter-1";
    await flushPromises();
    expect(liveState.value).toMatchObject({ encounter_id: "encounter-1", current_round: 3 });
  });

  // The half #833 did not report: a reused component kept the previous encounter's state.
  it("reloads when the id changes rather than keeping the previous encounter's state", async () => {
    fake.seed("encounter_state", [stateRow("encounter-1"), stateRow("encounter-2")]);
    const id = ref<string | null>("encounter-1");
    useEncounterLive(() => id.value);
    await flushPromises();
    expect(liveState.value?.encounter_id).toBe("encounter-1");

    id.value = "encounter-2";
    await flushPromises();
    expect(liveState.value?.encounter_id).toBe("encounter-2");
  });

  it("clears state when the id goes away, rather than showing a stale one as running", async () => {
    fake.seed("encounter_state", [stateRow("encounter-1")]);
    const id = ref<string | null>("encounter-1");
    const { isLive } = useEncounterLive(() => id.value);
    await flushPromises();
    expect(isLive.value).toBe(true);

    id.value = null;
    await flushPromises();
    expect(liveState.value).toBeNull();
    expect(isLive.value).toBe(false);
  });

  it("is not live when the row on screen belongs to another encounter or has ended", async () => {
    fake.seed("encounter_state", [stateRow("encounter-1", { is_running: false })]);
    const ended = useEncounterLive(() => "encounter-1");
    await flushPromises();
    expect(ended.isLive.value).toBe(false);

    liveState.value = stateRow("encounter-2") as unknown as EncounterState;
    expect(ended.isLive.value).toBe(false);
  });
});

describe("the map's own state", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function live(over: Record<string, unknown> = {}) {
    fake.seed("encounter_state", [stateRow("encounter-1", over)]);
    const api = useEncounterLive(() => "encounter-1");
    await vi.advanceTimersByTimeAsync(0);
    return api;
  }
  const updates = () => fake.calls.filter((c) => c.target === "encounter_state" && c.op === "update");

  // #1120: a second map window writes the map's own state. Riding the roster
  // push, it wrote its stale copy of the roster over the runner's last change.
  it("writes the darkness on its own, leaving the roster as the runner left it", async () => {
    const { scheduleMapPush } = await live({ current_round: 5, combatants_live: [tokenAt("g1", null)] });
    const zones = [{ id: "z1", x: 2.5, y: 3, radius: 15 }];
    scheduleMapPush({ magicalDarkness: zones });
    await vi.advanceTimersByTimeAsync(400);
    expect(fake.rows("encounter_state")[0]).toMatchObject({ magical_darkness: zones, current_round: 5, combatants_live: [tokenAt("g1", null)] });
    expect(liveState.value?.magical_darkness).toEqual(zones);
  });

  it("writes a burst of darkness changes as one update carrying the last", async () => {
    const { scheduleMapPush } = await live();
    scheduleMapPush({ magicalDarkness: [{ id: "z1", x: 1, y: 1, radius: 15 }] });
    scheduleMapPush({ magicalDarkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
    await vi.advanceTimersByTimeAsync(400);
    expect(updates()).toHaveLength(1);
    expect(fake.rows("encounter_state")[0]).toMatchObject({ magical_darkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
  });

  // Leaving the runner for the battle map unmounts it, and dropping a pending
  // push kept the last sphere of darkness from the players.
  it("sends a pending map push when the window unmounts, rather than dropping it", async () => {
    fake.seed("encounter_state", [stateRow("encounter-1")]);
    let api!: ReturnType<typeof useEncounterLive>;
    const wrapper = mount(defineComponent({ setup() { api = useEncounterLive(() => "encounter-1"); return () => null; } }));
    await vi.advanceTimersByTimeAsync(0);
    api.scheduleMapPush({ magicalDarkness: [{ id: "z9", x: 1, y: 1, radius: 15 }] });
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.rows("encounter_state")[0]!.magical_darkness).toEqual([{ id: "z9", x: 1, y: 1, radius: 15 }]);
  });

  it("writes nothing when there is no row to write to", async () => {
    const { scheduleMapPush } = useEncounterLive(() => "encounter-1");
    await vi.advanceTimersByTimeAsync(0);
    scheduleMapPush({ magicalDarkness: [] });
    await vi.advanceTimersByTimeAsync(400);
    expect(updates()).toEqual([]);
  });
});

describe("usePlayerEncounterLive", () => {
  const playerView = (encounter_id: string) => stateRow(encounter_id);

  function mountPlayer(campaignId: () => string | null) {
    let api!: ReturnType<typeof usePlayerEncounterLive>;
    const wrapper = mount(defineComponent({ setup() { api = usePlayerEncounterLive(campaignId); return () => null; } }));
    return { api, wrapper };
  }

  // Bug caught live (17 Nov 2026): at the AI table the fight is followed as the Dungeon Master's own row on a page
  // inside the player layout, which mounts this reader too. The fight is not shared with players, so the projection
  // said "no fight" on every ring and wiped the followed row: a token just moved shot back to its old square.
  it("leaves the row alone while a follower of the fight holds it", async () => {
    fake.seed("encounter_state", [stateRow("encounter-1", { current_round: 2 })]);
    fake.onRpc("get_player_encounter_state", () => []);
    const wrapper = mount(defineComponent({
      setup() {
        useEncounterLive(() => "encounter-1", { follow: true });
        usePlayerEncounterLive(() => "campaign-1");
        return () => null;
      },
    }));
    await flushPromises();
    expect(liveState.value).toMatchObject({ encounter_id: "encounter-1", current_round: 2 });
    // The row must never be gone, not even for the moment between the two readers' answers: that moment is when
    // the board redraws from stale squares.
    const seen: Array<string | null> = [];
    const stop = watch(liveState, (row) => seen.push(row ? row.encounter_id : null), { flush: "sync" });
    rings.ring.forEach((fire) => fire({ campaignId: "campaign-1", table: "encounter_state" }));
    await flushPromises();
    stop();
    expect(seen).not.toContain(null);
    expect(liveState.value).toMatchObject({ encounter_id: "encounter-1", current_round: 2 });
    wrapper.unmount();
  });

  // The projection gives the rules of an applied event only for a character the caller plays; the player's own rolls read them from the store.
  it("fails if the rules of the effects on the player's own character do not reach the store, or outlive the fight", async () => {
    const mine = { instance_id: "c1", party_member_id: "pm-1", fight_effects: [{ id: "gas:0", label: "Gas", effects: [{ kind: "note", text: "x" }] }] };
    const theirs = { instance_id: "c2", party_member_id: "pm-2", fight_effects: [{ id: "gas:0", label: "Gas" }] };
    let served: unknown[] = [stateRow("e1", { combatants_live: [mine, theirs] })];
    fake.onRpc("get_player_encounter_state", () => served);
    mountPlayer(() => "campaign-1");
    await flushPromises();
    expect(useFightEffectsStore().byMember).toEqual({ "pm-1": [{ id: "gas:0", label: "Gas", shown: true, effects: [{ kind: "note", text: "x" }] }] });
    served = [];
    rings.ring.forEach((fire) => fire({ campaignId: "campaign-1", table: "encounter_state" }));
    await flushPromises();
    expect(useFightEffectsStore().byMember).toEqual({});
  });

  // Bug caught: the fight's effects kept on the character's rolls after the player screens closed, with nothing left to end them.
  it("drops the effects when the reader goes away", async () => {
    const mine = { instance_id: "c1", party_member_id: "pm-1", fight_effects: [{ id: "gas:0", label: "Gas", effects: [{ kind: "note", text: "x" }] }] };
    fake.onRpc("get_player_encounter_state", () => [stateRow("e1", { combatants_live: [mine] })]);
    const { wrapper } = mountPlayer(() => "campaign-1");
    await flushPromises();
    expect(Object.keys(useFightEffectsStore().byMember)).toEqual(["pm-1"]);
    wrapper.unmount();
    expect(useFightEffectsStore().byMember).toEqual({});
  });

  it("reads the player-safe projection of the campaign and re-reads on that campaign's ring, not another's", async () => {
    let served = [playerView("e1")];
    fake.onRpc("get_player_encounter_state", () => served);
    const { api, wrapper } = mountPlayer(() => "campaign-1");
    await flushPromises();
    expect(api.liveState.value?.encounter_id).toBe("e1");
    expect(api.liveStateLoaded.value).toBe(true);

    served = [playerView("e2")];
    rings.ring.forEach((fire) => fire({ campaignId: "campaign-9", table: "encounter_state" }));
    await flushPromises();
    expect(api.liveState.value?.encounter_id).toBe("e1");

    rings.ring.forEach((fire) => fire({ campaignId: "campaign-1", table: "encounter_state" }));
    await flushPromises();
    expect(api.liveState.value?.encounter_id).toBe("e2");

    served = [];
    rings.reconcile.forEach((fire) => fire("campaign-1"));
    await flushPromises();
    expect(api.liveState.value).toBeNull();
    wrapper.unmount();
  });

  // #1437: the projection hides a fight outside an open session, and ending a session writes nothing on the fight.
  it("re-reads when the campaign's session rings, so the fight leaves and returns with the session", async () => {
    let served = [playerView("e1")];
    fake.onRpc("get_player_encounter_state", () => served);
    const { api } = mountPlayer(() => "campaign-1");
    await flushPromises();

    served = [];
    rings.ring.forEach((fire) => fire({ campaignId: "campaign-1", table: "campaign_sessions" }));
    await flushPromises();
    expect(api.liveState.value).toBeNull();
  });

  it("keeps the fight on screen when a re-read fails", async () => {
    vi.useFakeTimers();
    try {
      fake.onRpc("get_player_encounter_state", () => [playerView("e1")]);
      const { api, wrapper } = mountPlayer(() => "campaign-1");
      await vi.advanceTimersByTimeAsync(0);
      expect(api.liveState.value?.encounter_id).toBe("e1");

      fake.failNext("get_player_encounter_state", { message: "network" });
      rings.ring.forEach((fire) => fire({ campaignId: "campaign-1", table: "encounter_state" }));
      // The failure is reported from a timer so Sentry sees it.
      await expect(vi.advanceTimersByTimeAsync(0)).rejects.toMatchObject({ message: "network" });
      expect(api.liveState.value?.encounter_id).toBe("e1");
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("never lets a slow answer for the campaign just left replace the one now active", async () => {
    let releaseFirst: (rows: unknown[]) => void = () => {};
    fake.onRpc("get_player_encounter_state", (args) =>
      args.p_campaign_id === "campaign-1"
        ? new Promise((resolve) => { releaseFirst = resolve; })
        : [playerView("second")],
    );
    const id = ref<string | null>("campaign-1");
    const { api, wrapper } = mountPlayer(() => id.value);
    await nextTick();
    id.value = "campaign-2";
    await flushPromises();
    expect(api.liveState.value?.encounter_id).toBe("second");

    releaseFirst([playerView("first")]);
    await flushPromises();
    expect(api.liveState.value?.encounter_id).toBe("second");
    wrapper.unmount();
  });

  it("clears the fight and stops listening when the campaign goes away", async () => {
    fake.onRpc("get_player_encounter_state", () => [playerView("e1")]);
    const id = ref<string | null>("campaign-1");
    const { api, wrapper } = mountPlayer(() => id.value);
    await flushPromises();
    expect(rings.ring).toHaveLength(1);

    id.value = null;
    await flushPromises();
    expect(api.liveState.value).toBeNull();
    expect(rings.ring).toHaveLength(0);
    wrapper.unmount();
  });
});

describe("following the live row", () => {
  // Followers are shared across the module, so a test that failed before
  // unmounting would leave the next one listening through its listener.
  const mounted: { unmount(): void }[] = [];
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    vi.useRealTimers();
  });

  const ringRow = () => rings.ring.forEach((fire) => fire({ campaignId: "campaign-1", table: "encounter_state" }));
  const setRow = async (over: Record<string, unknown>) => {
    await fake.client.from("encounter_state").update(over).eq("encounter_id", "encounter-1");
  };

  async function mountLive(follow: boolean, over: Record<string, unknown> = {}) {
    fake.seed("encounter_state", [stateRow("encounter-1", over)]);
    let api!: ReturnType<typeof useEncounterLive>;
    const wrapper = mount(defineComponent({ setup() { api = useEncounterLive(() => "encounter-1", { follow }); return () => null; } }));
    mounted.push(wrapper);
    await vi.advanceTimersByTimeAsync(0);
    return { api, wrapper };
  }

  // #1120: the map in a second window loaded the row once and froze there.
  it("re-reads the row when the campaign rings, so a window that follows the fight sees the runner's changes", async () => {
    await mountLive(true);
    const before = liveRevision.value;
    await setRow({ current_round: 4 });
    ringRow();
    await vi.advanceTimersByTimeAsync(0);
    expect(liveState.value?.current_round).toBe(4);
    expect(liveRevision.value).toBe(before + 1);
  });

  it("does not listen for a page that only needs to stop a fight", async () => {
    await mountLive(false);
    expect(rings.ring).toHaveLength(0);
  });

  it("stops listening once the last follower leaves", async () => {
    const first = await mountLive(true);
    const second = mount(defineComponent({ setup() { useEncounterLive(() => "encounter-1", { follow: true }); return () => null; } }));
    expect(rings.ring).toHaveLength(1);
    first.wrapper.unmount();
    mounted.length = 0;
    expect(rings.ring).toHaveLength(1);
    second.unmount();
    expect(rings.ring).toHaveLength(0);
  });

  // A ring from someone else landing while a map change waits to be written
  // handed back the row without it, and the change flashed back.
  it("holds a read back while this tab has a write pending, then reads once it is written", async () => {
    const { api } = await mountLive(true);
    api.scheduleMapPush({ magicalDarkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
    await setRow({ current_round: 6 });
    ringRow();
    await vi.advanceTimersByTimeAsync(0);
    expect(liveState.value?.current_round).toBe(1);

    await vi.advanceTimersByTimeAsync(400);
    expect(liveState.value).toMatchObject({ current_round: 6, magical_darkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
  });

  it("does not even ask for the row while a write is pending", async () => {
    const { api } = await mountLive(true);
    const reads = () => fake.calls.filter((c) => c.target === "encounter_state" && c.op === "select").length;
    const before = reads();
    api.scheduleMapPush({ magicalDarkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
    ringRow();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(before);
  });

  it("drops a read that a write overtook in flight, and reads again after it", async () => {
    const { api } = await mountLive(true);
    await setRow({ current_round: 6 });
    ringRow();
    api.scheduleMapPush({ magicalDarkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(liveState.value?.current_round).toBe(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(liveState.value).toMatchObject({ current_round: 6, magical_darkness: [{ id: "z2", x: 2, y: 2, radius: 15 }] });
  });

  it("shows a token where the DM put it at once, and writes it through the position function", async () => {
    const moves: unknown[] = [];
    fake.onRpc("update_combatant_position", (args) => { moves.push(args); return null; });
    const { api } = await mountLive(true, { combatants_live: [tokenAt("g1", { x: 0, y: 0 })] });
    const moving = api.moveToken("g1", { x: 4, y: 2 });
    expect(liveState.value?.combatants_live[0]?.position).toEqual({ x: 4, y: 2 });
    await moving;
    expect(moves).toEqual([{ p_encounter_state_id: "state-encounter-1", p_instance_id: "g1", p_position: { x: 4, y: 2 } }]);
  });

  // Every run is a saved row (#1201): a token is placed before the fight is shown to the players.
  it("fails if a token cannot be placed on a fight that is not live yet", async () => {
    const moves: unknown[] = [];
    fake.onRpc("update_combatant_position", (args) => { moves.push(args); return null; });
    const { api } = await mountLive(true, { is_running: false, combatants_live: [tokenAt("g1", null)] });
    await api.moveToken("g1", { x: 4, y: 2 });
    expect(moves).toHaveLength(1);
    expect(liveState.value?.combatants_live[0]?.position).toEqual({ x: 4, y: 2 });
  });

  it("puts a refused move back where the row has it, and says so", async () => {
    const { api } = await mountLive(true, { combatants_live: [tokenAt("g1", { x: 0, y: 0 })] });
    fake.failNext("update_combatant_position", { code: "P0001", message: "not a member of this campaign" });
    await expect(api.moveToken("g1", { x: 4, y: 2 })).rejects.toMatchObject({ code: "P0001" });
    await vi.advanceTimersByTimeAsync(0);
    expect(liveState.value?.combatants_live[0]?.position).toEqual({ x: 0, y: 0 });
  });
});

describe("updateCombatantPosition", () => {
  it("raises the server's refusal to move a token the caller does not own", async () => {
    fake.failNext("update_combatant_position", { code: "42501", message: "not your token" });
    await expect(updateCombatantPosition("s1", "inst-1", { x: 1, y: 1 })).rejects.toMatchObject({ code: "42501" });
  });
});
