import { describe, it, expect, beforeEach, vi } from "vitest";
import { computed, effectScope, reactive, ref } from "vue";
import type { AudioTriggerEvent } from "@/lib/audio/audioTriggers";
import type { Location } from "@/types/location.types";

/**
 * The composable's contract: ambience follows where the party actually is,
 * and only while a session is running. A DM tidying the Atlas on a Tuesday
 * must not start music because they changed a dropdown, and a browsed
 * location must never compete with wherever the party actually stands.
 */

const session = ref<{ id: string } | null>(null);
const loaded = ref(true);
const activeCampaign = ref<{ current_location_id: string | null } | null>(null);
const locations = ref<Location[] | undefined>([]);

/** Open (or close) the campaign's session, as the session row's arrival does. */
const sessionRunning = {
  set value(running: boolean) {
    session.value = running ? { id: "s1" } : null;
  },
};

vi.mock("@/composables/campaign/useCampaignSession", () => ({
  useCampaignSession: () => ({ session, loaded, isRunning: computed(() => session.value !== null) }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => reactive({ activeCampaign }) }));
let locationsEnabled: (() => boolean) | undefined;
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: (enabled?: () => boolean) => {
    locationsEnabled = enabled;
    return { data: locations };
  },
}));

/** An empty inheritance index — every test that isn't about inheritance itself. */
function noAncestors(...locs: Location[]): ReadonlyMap<string, Location> {
  return new Map(locs.map((loc) => [loc.id, loc]));
}

function place(over: Partial<Location> & { id: string }): Location {
  return {
    user_id: "u", campaign_id: "c", parent_id: null, name: over.id,
    location_type: "building", description: null, notes: null, tags: [],
    image_url: null, map_url: null, map_pins: [], is_map_shared: false,
    audience: "nobody", audience_members: [], player_summary: null, is_description_shared: false,
    is_npcs_shared: false, is_inventory_shared: false, npc_owner_id: null,
    related_location_ids: [], source_map_id: null, is_battle_map: false,
    grid_calibration: null, era_start: null, era_end: null,
    audio_theme: null, sort_order: null, created_at: "", updated_at: "",
    ...over,
  } as Location;
}

/** Let the watcher's post-flush callback settle. */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function mount() {
  const triggers = await import("@/lib/audio/audioTriggers");
  const mod = await import("@/composables/campaign/usePartyAmbience");
  const events: AudioTriggerEvent[] = [];
  const off = triggers.onAudioTrigger((event) => events.push(event));
  const scope = effectScope();
  scope.run(() => mod.usePartyAmbience());
  await flush();
  return { ...mod, ...triggers, scope, events, off };
}

beforeEach(async () => {
  vi.resetModules();
  session.value = null;
  loaded.value = true;
  activeCampaign.value = null;
  locations.value = [];
  const { clearAudioTriggerHandlers } = await import("@/lib/audio/audioTriggers");
  clearAudioTriggerHandlers();
});

describe("usePartyAmbience reads", () => {
  it("does not load the location list until a session is running", async () => {
    const { scope, off } = await mount();
    expect(locationsEnabled?.()).toBe(false);
    sessionRunning.value = true;
    expect(locationsEnabled?.()).toBe(true);
    off();
    scope.stop();
  });
});

describe("resolvePartyAmbience", () => {
  it("requests nothing when no session is running, wherever the party stands", async () => {
    const { resolvePartyAmbience } = await import("@/composables/campaign/usePartyAmbience");
    const loc = place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" });
    expect(resolvePartyAmbience(false, loc, noAncestors(loc))).toBeNull();
  });

  it("requests nothing when nothing in the chain has ever been themed", async () => {
    const { resolvePartyAmbience } = await import("@/composables/campaign/usePartyAmbience");
    const loc = place({ id: "l1", name: "A Nameless Room", audio_theme: null });
    expect(resolvePartyAmbience(true, loc, noAncestors(loc))).toBeNull();
  });

  it("requests nothing when the party's location is not yet known", async () => {
    const { resolvePartyAmbience } = await import("@/composables/campaign/usePartyAmbience");
    expect(resolvePartyAmbience(true, null, noAncestors())).toBeNull();
  });

  it("resolves the party's own themed ambience during a session", async () => {
    const { resolvePartyAmbience, partyAmbienceSourceId } = await import("@/composables/campaign/usePartyAmbience");
    const loc = place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" });
    expect(resolvePartyAmbience(true, loc, noAncestors(loc))).toEqual({
      sourceId: partyAmbienceSourceId("l1"),
      theme: "tavern",
      slot: "ambient",
      label: "The Yawning Portal",
      kind: "location",
    });
  });

  it("inherits the nearest themed ancestor's theme, but keeps the room's own name as the label", async () => {
    const { resolvePartyAmbience, partyAmbienceSourceId } = await import("@/composables/campaign/usePartyAmbience");
    const site = place({ id: "site", name: "Ashmouth Undercroft", audio_theme: "dungeon-wet" });
    const room = place({ id: "room", name: "Gatehouse Stair", parent_id: "site", audio_theme: null });
    expect(resolvePartyAmbience(true, room, noAncestors(site, room))).toEqual({
      // Keyed on the ancestor that owns the theme, not the room — see the
      // sourceId comment on resolvePartyAmbience for why that is load-bearing.
      sourceId: partyAmbienceSourceId("site"),
      theme: "dungeon-wet",
      slot: "ambient",
      label: "Gatehouse Stair",
      kind: "location",
    });
  });

  it("requests nothing for a room that is deliberately silent, own or inherited", async () => {
    const { resolvePartyAmbience } = await import("@/composables/campaign/usePartyAmbience");
    const ownSilence = place({ id: "l1", name: "Abbot's Cell", audio_theme: "silence" });
    expect(resolvePartyAmbience(true, ownSilence, noAncestors(ownSilence))).toBeNull();

    const site = place({ id: "site", name: "Ashmouth Undercroft", audio_theme: "silence" });
    const room = place({ id: "room", name: "A Quiet Room", parent_id: "site", audio_theme: null });
    expect(resolvePartyAmbience(true, room, noAncestors(site, room))).toBeNull();
  });
});

describe("usePartyAmbience", () => {
  // A reload mid-session used to read as the session starting: the scene
  // restarted from its first track and the soundboard widget popped open.
  it("does not restart the party's ambience when the page reloads into a running session", async () => {
    activeCampaign.value = { current_location_id: "l1" };
    loaded.value = false;
    locations.value = undefined;
    const { events } = await mount();

    // The arrival order of a real reload: the open session row, then the list.
    session.value = { id: "s1" };
    loaded.value = true;
    await flush();
    locations.value = [
      place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" }),
      place({ id: "l2", name: "Undermountain", audio_theme: "dungeon" }),
    ];
    await flush();
    expect(events).toEqual([]);

    // It still follows the party from there.
    activeCampaign.value = { current_location_id: "l2" };
    await flush();
    expect(events).toEqual([
      { type: "request", request: expect.objectContaining({ sourceId: "party:l2", theme: "dungeon" }) },
      { type: "release", sourceId: "party:l1" },
    ]);
  });

  it("starts the ambience for a session opened after the page loaded", async () => {
    locations.value = [place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" })];
    activeCampaign.value = { current_location_id: "l1" };
    const { events } = await mount();

    // A session started (or continued) on any device, after this page arrived.
    session.value = { id: "s2" };
    await flush();

    expect(events).toEqual([
      { type: "request", request: expect.objectContaining({ sourceId: "party:l1", theme: "tavern" }) },
    ]);
  });

  it("never requests while no session is running", async () => {
    locations.value = [place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" })];
    activeCampaign.value = { current_location_id: "l1" };

    const { events } = await mount();

    expect(events).toEqual([]);
  });

  it("requests the party's location the moment a session starts", async () => {
    locations.value = [place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" })];
    activeCampaign.value = { current_location_id: "l1" };
    const { events } = await mount();

    sessionRunning.value = true;
    await flush();

    expect(events).toEqual([
      {
        type: "request",
        request: expect.objectContaining({ sourceId: "party:l1", theme: "tavern", label: "The Yawning Portal" }),
      },
    ]);
  });

  // Request the new room before releasing the old one, so two themed rooms
  // cross over instead of cutting to silence.
  it("crosses over to the new room before releasing the old one when the party moves", async () => {
    locations.value = [
      place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" }),
      place({ id: "l2", name: "Undermountain", audio_theme: "dungeon" }),
    ];
    activeCampaign.value = { current_location_id: "l1" };
    sessionRunning.value = true;
    const { events } = await mount();
    events.length = 0; // discard the initial request made on mount

    activeCampaign.value = { current_location_id: "l2" };
    await flush();

    expect(events).toEqual([
      { type: "request", request: expect.objectContaining({ sourceId: "party:l2", theme: "dungeon" }) },
      { type: "release", sourceId: "party:l1" },
    ]);
  });

  // The property the theme-owner sourceId exists for: `useAudioThemeTriggers`
  // releases an ambient scene by target id with no reference count, so a
  // room-keyed sourceId would request the still-playing scene under a new id
  // (a no-op) and then release the old one, stopping it outright. Keyed on
  // the ancestor instead, both rooms resolve to the same sourceId and the
  // party walking between them must not touch the bus at all.
  it("touches the bus not at all when the party moves between two rooms inheriting the same theme", async () => {
    locations.value = [
      place({ id: "site", name: "Ashmouth Undercroft", audio_theme: "dungeon-wet" }),
      place({ id: "l1", name: "Gatehouse Stair", parent_id: "site", audio_theme: null }),
      place({ id: "l2", name: "Cistern", parent_id: "site", audio_theme: null }),
    ];
    activeCampaign.value = { current_location_id: "l1" };
    sessionRunning.value = true;
    const { events } = await mount();
    events.length = 0; // discard the initial request made on mount

    activeCampaign.value = { current_location_id: "l2" };
    await flush();

    expect(events).toEqual([]);
  });

  // A competing request from a different producer (today the Atlas pane's
  // Play ambience button) must never touch the party's own scene.
  it("keeps its own scene regardless of a differently-sourced request or release", async () => {
    locations.value = [place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" })];
    activeCampaign.value = { current_location_id: "l1" };
    sessionRunning.value = true;
    const { events, requestAudioTheme, releaseAudioTheme } = await mount();
    events.length = 0;

    requestAudioTheme({
      sourceId: "location:other-room", theme: "dungeon", slot: "ambient", label: "Some Other Room", kind: "location",
    });
    releaseAudioTheme("location:other-room");
    await flush();

    expect(events.some((e) => e.type === "request" && e.request.sourceId === "party:l1")).toBe(false);
    expect(events.some((e) => e.type === "release" && e.sourceId === "party:l1")).toBe(false);
  });

  it("hands the slot back when the session ends", async () => {
    locations.value = [place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" })];
    activeCampaign.value = { current_location_id: "l1" };
    sessionRunning.value = true;
    const { events } = await mount();
    events.length = 0;

    sessionRunning.value = false;
    await flush();

    expect(events).toEqual([{ type: "release", sourceId: "party:l1" }]);
  });

  it("releases on unmount rather than leaving a scene stuck playing", async () => {
    locations.value = [place({ id: "l1", name: "The Yawning Portal", audio_theme: "tavern" })];
    activeCampaign.value = { current_location_id: "l1" };
    sessionRunning.value = true;
    const { events, scope } = await mount();
    events.length = 0;

    scope.stop();
    await flush();

    expect(events).toEqual([{ type: "release", sourceId: "party:l1" }]);
  });
});
