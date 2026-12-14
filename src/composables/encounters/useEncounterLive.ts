import { ref, computed, watch, onUnmounted, toValue, type MaybeRefOrGetter } from "vue";
import { supabase } from "@/lib/supabase";
import { onCampaignReconcile, onCampaignRing } from "@/lib/campaignLiveSync/rings";
import { useCampaignStore } from "@/stores/campaign";
import { useFightEffectsStore } from "@/stores/fightEffects";
import { isTestRun } from "@/rules/fight/testRun";
import { heldEffectsByMember } from "@/rules/fight/heldEffects";
import type { EncounterState, MagicalDarknessZone, RunningEncounterState } from "@/types/encounter.types";

// ── Module-level singleton for running encounters ──────────────────────────────
let stopRunRings: (() => void) | null = null;
let runRefCount = 0;
let stopRunWatcher: (() => void) | null = null;
// Every fight that is under way: not ended, and past round 0.
const underwayStates = ref<RunningEncounterState[]>([]);
// The shared ones only. "Running" means the players see it, which is what the banner, rail and widgets show.
const runningStates = computed(() => underwayStates.value.filter((s) => s.is_running));
const runningLoaded = ref(false);

export function useRunningEncounters() {
  const campaign = useCampaignStore();

  async function fetchRunning(campaignId: string) {
    if (!campaignId) { underwayStates.value = []; return; }
    // Only the columns the running-list consumers read (the banner, session rail,
    // encounter lists, their Resume buttons and the initiative widget). `combatants_live` stays because
    // the widget draws its rows from it; `events_fired` and the rest
    // are not read by anything here and are the bulk of a row.
    const { data, error } = await supabase
      .from("encounter_state")
      .select("encounter_id, is_running, current_round, active_combatant_index, combatants_live, started_at, session_id")
      .eq("campaign_id", campaignId)
      .is("ended_at", null)
      .gt("current_round", 0)
      .overrideTypes<RunningEncounterState[], { merge: false }>();
    // A failed read keeps the list as it was: clearing it would hide a live
    // fight from the banner and rail over a transient error.
    if (error) throw error;
    if (campaign.activeCampaignId === campaignId) {
      underwayStates.value = data;
      runningLoaded.value = true;
    }
  }

  // The doorbell says an encounter_state row changed, never which; re-read the
  // fights under way. Every ring is read, this tab's own included: starting and
  // ending a fight write the row but nothing here patches `underwayStates` from the
  // response, so the ring is the only thing that tells this list. Rings arrive in
  // bursts (every HP tick pushes), so one read runs at a time and a ring that
  // lands meanwhile schedules exactly one more.
  function subscribe(campaignId: string) {
    stopRunRings?.();
    let reading = false;
    let again = false;
    const reread = async () => {
      if (reading) { again = true; return; }
      reading = true;
      try {
        do {
          again = false;
          await fetchRunning(campaignId);
        } while (again && campaign.activeCampaignId === campaignId);
      } catch (error) {
        // Reported from a timer: a throw inside a listener or a console call does
        // not reliably reach Sentry.
        setTimeout(() => { throw error; });
      } finally {
        reading = false;
      }
    };
    void reread();
    const offRing = onCampaignRing(["encounter_state"], (ring) => {
      if (ring.campaignId === campaignId && campaign.activeCampaignId === campaignId) void reread();
    });
    const offReconcile = onCampaignReconcile((id) => {
      if (id === campaignId) void reread();
    });
    stopRunRings = () => { offRing(); offReconcile(); };
  }

  runRefCount++;
  if (runRefCount === 1) {
    stopRunWatcher = watch(
      () => campaign.activeCampaignId,
      (campaignId) => {
        stopRunRings?.();
        stopRunRings = null;
        underwayStates.value = [];
        runningLoaded.value = false;
        if (campaignId) subscribe(campaignId);
      },
      { immediate: true },
    );
  }

  onUnmounted(() => {
    runRefCount--;
    if (runRefCount === 0) {
      stopRunWatcher?.();
      stopRunWatcher = null;
      stopRunRings?.();
      stopRunRings = null;
      underwayStates.value = [];
    }
  });

  return {
    runningStates,
    runningLoaded,
    isEncounterRunning: (id: string) => runningStates.value.some((s) => s.encounter_id === id),
    /** A fight to resume rather than start, shared or not. */
    isEncounterUnderway: (id: string) => underwayStates.value.some((s) => s.encounter_id === id),
    /** The round of a fight under way (null when it is not), for "Paused · round N". */
    underwayRound: (id: string): number | null => underwayStates.value.find((s) => s.encounter_id === id)?.current_round ?? null,
    /** A fight the players never see (no session named when it began): it never competes for being the live one. */
    isEncounterTestRun: (id: string) => underwayStates.value.some((s) => s.encounter_id === id && isTestRun(s)),
    anyRunning: computed(() => runningStates.value.length > 0),
    firstRunning: computed(() => runningStates.value[0] ?? null),
  };
}

// ── Shared live state (module-level so player + DM composable share it) ───────
// Exported so PlayerLayout can keep the subscription alive and PlayerEncounterView
// can read the same reactive ref without needing its own subscription.
export const liveState = ref<EncounterState | null>(null);
const liveStateLoaded = ref(false);
let stopPlayerRings: (() => void) | null = null;

// ── DM writes ──────────────────────────────────────────────────────────────────
// The fight itself (roster, turn, fired events, starting, ending) is never written from here: the
// runner sends commands to the server, which saves the row (`useFightCommands`, #1201). What is left
// are the two writes that are not commands:
//   - token positions, written one combatant at a time by `update_combatant_position` from any
//     battle map, the DM's and the players';
//   - the map's own state (magical darkness), written by the DM's battle map without touching the
//     roster.
// Both show at once and are written behind it; a read of the row waits for them (see `follow`).

/** One debounced write: a burst collapses into the last call, and `flush` sends it now. */
function debounced() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let run: (() => void) | null = null;
  function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    const fn = run;
    run = null;
    fn?.();
  }
  return {
    schedule(fn: () => void) {
      if (timer) clearTimeout(timer);
      run = fn;
      timer = setTimeout(flush, 300);
    },
    flush,
    get pending() {
      return timer !== null;
    },
  };
}
const mapPush = debounced();
let pendingMapPatch: MapPatch = {};
let writesInFlight = 0;
let writeGeneration = 0;
let rereadAfterWrites: (() => void) | null = null;

interface MapPatch {
  magical_darkness?: MagicalDarknessZone[];
}

function writesPending(): boolean {
  return mapPush.pending || writesInFlight > 0;
}

async function trackWrite<T>(write: () => Promise<T>): Promise<T> {
  writesInFlight++;
  writeGeneration++;
  try {
    return await write();
  } finally {
    writesInFlight--;
    if (!writesPending() && rereadAfterWrites) {
      const reread = rereadAfterWrites;
      rereadAfterWrites = null;
      reread();
    }
  }
}

// ── Following the live row ─────────────────────────────────────────────────────
// A window that shows a live fight it does not run (the battle map in a second
// window, #1120) learns of every change through the campaign doorbell: the row
// rings, and the window re-reads it. The runner follows too, so a change made in a
// second window is the one the runner shows.
//
// A read never lands over this tab's own pending write. The tab holds a change
// the row does not have yet (a token just dragged, a sphere of darkness), and adopting the
// older row would flash it back. Such a read waits for the writes to settle and is made
// again; the write's own ring would bring one, but a failed write rings nothing.
const followers = new Map<string, { refs: number; reread: () => void; stop: () => void }>();

/** Bumped each time a followed read is adopted: the runner's transport takes the row from it (`useFightCommands`). */
export const liveRevision = ref(0);

function follow(encounterId: string, campaignId: string): () => void {
  const existing = followers.get(encounterId);
  if (existing) {
    existing.refs++;
    return () => release(encounterId);
  }
  let reading = false;
  let again = false;
  const readOnce = async () => {
    if (writesPending()) {
      rereadAfterWrites = reread;
      return;
    }
    const generation = writeGeneration;
    const { data, error } = await supabase
      .from("encounter_state")
      .select("*")
      .eq("encounter_id", encounterId)
      .maybeSingle()
      .overrideTypes<EncounterState, { merge: false }>();
    if (error) throw error;
    if (!followers.has(encounterId)) return;
    if (generation !== writeGeneration || writesPending()) {
      rereadAfterWrites = reread;
      return;
    }
    liveState.value = data ?? null;
    liveRevision.value++;
  };
  const reread = async () => {
    if (reading) { again = true; return; }
    reading = true;
    try {
      do {
        again = false;
        await readOnce();
      } while (again && followers.has(encounterId));
    } catch (error) {
      // Reported from a timer: a throw inside a listener does not reliably reach Sentry.
      setTimeout(() => { throw error; });
    } finally {
      reading = false;
    }
  };
  const offRing = onCampaignRing(["encounter_state"], (ring) => {
    if (ring.campaignId === campaignId) void reread();
  });
  const offReconcile = onCampaignReconcile((id) => {
    if (id === campaignId) void reread();
  });
  followers.set(encounterId, {
    refs: 1,
    reread: () => void reread(),
    stop: () => { offRing(); offReconcile(); },
  });
  return () => release(encounterId);
}

function release(encounterId: string) {
  const entry = followers.get(encounterId);
  if (!entry) return;
  entry.refs--;
  if (entry.refs > 0) return;
  entry.stop();
  followers.delete(encounterId);
}

// ── DM composable ──────────────────────────────────────────────────────────────
// `string | null` rather than `string`, deliberately: an encounter being
// created has no id yet, and the previous signature forced the caller to lie
// about that with `?? ""` — which is how an empty UUID reached PostgREST and
// came back 400 (#833). Absence is a real state here, so the type says so.
//
// `follow` keeps the live row current from the doorbell (see "Following the live
// row" above): the runner and the battle map pass it; a page that only needs to
// stop a fight does not.
export function useEncounterLive(
  encounterId: MaybeRefOrGetter<string | null>,
  options: { follow?: boolean } = {},
) {
  const campaign = useCampaignStore();

  /**
   * The battle map's own state, debounced: only the columns given are written, and
   * patches inside one burst merge, so one burst of pushes is one write.
   */
  function scheduleMapPush(patch: { magicalDarkness?: MagicalDarknessZone[] }) {
    if (patch.magicalDarkness !== undefined) pendingMapPatch.magical_darkness = patch.magicalDarkness;
    mapPush.schedule(() => {
      const columns = pendingMapPatch;
      pendingMapPatch = {};
      void trackWrite(() => pushMap(columns));
    });
  }

  async function pushMap(columns: MapPatch) {
    if (!liveState.value) return;
    const id = toValue(encounterId);
    if (!id) return;
    const { error } = await supabase
      .from("encounter_state")
      .update(columns)
      .eq("encounter_id", id);
    if (error) throw error;
    if (liveState.value) liveState.value = { ...liveState.value, ...columns };
  }

  /**
   * Moves one token on the fight's board: shown at once, then written through the
   * same atomic function the players use, which lets the campaign's DM move any
   * combatant. A refused move is re-read away and thrown for the caller to report.
   * Every run is a saved row, so a token can be placed whether or not the players see the fight.
   */
  async function moveToken(instanceId: string, position: { x: number; y: number } | null) {
    const row = liveState.value;
    if (!row || row.encounter_id !== toValue(encounterId)) return;
    liveState.value = {
      ...row,
      combatants_live: row.combatants_live.map((c) => (c.instance_id === instanceId ? { ...c, position } : c)),
    };
    try {
      await trackWrite(() => updateCombatantPosition(row.id, instanceId, position));
    } catch (error) {
      const id = toValue(encounterId);
      const entry = id ? followers.get(id) : undefined;
      if (entry) entry.reread();
      else void loadState();
      throw error;
    }
  }

  // Load existing state on mount (in case DM navigated away and back)
  async function loadState() {
    const id = toValue(encounterId);

    // An unsaved encounter has nothing to load. Clearing rather than leaving
    // the previous encounter's state in place matters: this component is reused
    // across route param changes, so a stale `liveState` would otherwise show
    // one encounter as running while a different one is on screen.
    if (!id) {
      liveState.value = null;
      liveStateLoaded.value = true;
      return;
    }

    const { data, error } = await supabase
      .from("encounter_state")
      .select("*")
      .eq("encounter_id", id)
      .maybeSingle()
      .overrideTypes<EncounterState, { merge: false }>();
    // Reported from a timer: this runs from a watcher, where a throw does not reliably reach Sentry.
    if (error) {
      setTimeout(() => { throw error; });
      return;
    }

    // The id may have moved on while this was in flight — switching encounters
    // quickly starts a second load before the first returns, and without this
    // the slower response wins and installs the wrong encounter's state.
    if (toValue(encounterId) !== id) return;

    liveState.value = data ?? null;
    liveStateLoaded.value = true;
  }

  // Re-run on id changes so a reused component instance (same-route param
  // change) loads the correct encounter's live state instead of the stale one.
  let unfollow: (() => void) | null = null;
  watch(
    [() => toValue(encounterId), () => campaign.activeCampaignId],
    ([id, campaignId], previous) => {
      if (!previous || previous[0] !== id) void loadState();
      unfollow?.();
      unfollow = options.follow && id && campaignId ? follow(id, campaignId) : null;
    },
    { immediate: true },
  );

  onUnmounted(() => {
    unfollow?.();
    // Send what is pending rather than drop it: a sphere of darkness placed just before leaving never reached the players.
    mapPush.flush();
  });

  return { liveState, liveStateLoaded, scheduleMapPush, moveToken };
}

/** Reads the followed row again now (after the DM's own lifecycle command), without waiting for its ring. A no-op when nothing follows it. */
export function refreshLiveState(encounterId: string): void {
  followers.get(encounterId)?.reread();
}

// ── Player composable ──────────────────────────────────────────────────────────
export function usePlayerEncounterLive(campaignId: MaybeRefOrGetter<string | null>) {
  let subscribedCampaignId: string | null = null;
  const fightEffects = useFightEffectsStore();

  async function fetchRunning(id: string) {
    const { data, error } = await supabase.rpc("get_player_encounter_state", {
      p_campaign_id: id,
    }).overrideTypes<EncounterState[], { merge: false }>();
    // A failed read keeps the fight on screen: clearing it would end the
    // player's combat view over a transient error.
    if (error) throw error;
    // A campaign switch can complete before its previous request. Never let
    // that stale response replace the active campaign's live encounter.
    if (id !== subscribedCampaignId) return;
    // A fight at the AI table is on a page inside the player layout, which mounts this reader too, while the fight
    // itself is followed as the Dungeon Master's own row. That fight is never shared with players, so this
    // projection answers "no fight" on every ring, and writing that over the followed row sent the board back to
    // stale squares: a token just moved shot home. While a follower holds the row, it is the follower's.
    if (followers.size > 0) {
      fightEffects.clear();
      return;
    }
    liveState.value = (data ?? [])[0] ?? null;
    liveStateLoaded.value = true;
    // What an applied event does to the characters this player plays, for their own rolls (#911 wave 7).
    if (liveState.value === null) fightEffects.clear();
    else fightEffects.set(heldEffectsByMember(liveState.value.combatants_live));
  }

  function subscribe(id: string): void {
    unsubscribe();
    subscribedCampaignId = id;
    liveStateLoaded.value = false;
    // Every DM push rings, so rings come in bursts. One read runs at a time and a
    // ring that lands meanwhile schedules exactly one more, so responses can never
    // land out of order.
    let reading = false;
    let again = false;
    const reread = async () => {
      if (reading) { again = true; return; }
      reading = true;
      try {
        do {
          again = false;
          await fetchRunning(id);
        } while (again && subscribedCampaignId === id);
      } catch (error) {
        // Reported from a timer: a throw inside a listener or a console call does
        // not reliably reach Sentry.
        setTimeout(() => { throw error; });
      } finally {
        reading = false;
      }
    };
    void reread();
    // `encounter_state` rings for every change to the row the player's
    // projection (get_player_encounter_state) is built from, including an NPC
    // identity change, so by the time the ring lands the projection is current.
    // The ring carries no combatant payload: resolve it through the server-side
    // projection before adopting anything.
    // The projection also answers "no fight" outside an open session, so a session starting or ending changes
    // what the player may see without touching the fight's row.
    const offRing = onCampaignRing(["encounter_state", "campaign_sessions"], (ring) => {
      if (ring.campaignId === id && subscribedCampaignId === id) void reread();
    });
    const offReconcile = onCampaignReconcile((campaign) => {
      if (campaign === id && subscribedCampaignId === id) void reread();
    });
    stopPlayerRings = () => { offRing(); offReconcile(); };
  }

  function unsubscribe(): void {
    subscribedCampaignId = null;
    stopPlayerRings?.();
    stopPlayerRings = null;
    // Nobody reads the fight any more, so nothing would ever end what it does to the characters.
    fightEffects.clear();
  }

  watch(
    () => toValue(campaignId),
    (id) => {
      if (id) subscribe(id);
      else {
        unsubscribe();
        liveState.value = null;
      }
    },
    { immediate: true },
  );

  onUnmounted(() => {
    unsubscribe();
  });

  return { liveState, liveStateLoaded };
}

/**
 * Moves one token on the live board, atomically, through
 * `update_combatant_position`: a player may move only their own character's
 * token, the campaign's DM any combatant (#1120).
 */
export async function updateCombatantPosition(
  encounterStateId: string,
  instanceId: string,
  position: { x: number; y: number } | null,
): Promise<void> {
  const { error } = await supabase.rpc("update_combatant_position", {
    p_encounter_state_id: encounterStateId,
    p_instance_id: instanceId,
    p_position: position,
  });
  if (error) throw error;
}
