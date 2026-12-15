import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerEncounterPanel from "./PlayerEncounterPanel.vue";

const h = vi.hoisted(() => ({
  /** What a read of each place id answers; an id absent here is a place withheld from this player. */
  places: {} as Record<string, unknown>,
  live: null as unknown,
  memberId: null as string | null,
  promptRoll: vi.fn(),
  /** Features the seated character holds, as the sheet's grants would load them. */
  features: [] as unknown[],
  grantsRead: vi.fn(),
  companions: [] as unknown[],
  updateCompanion: vi.fn(),
}));
vi.mock("@/composables/encounters/useCompanions", async () => {
  const { computed } = await import("vue");
  return {
    useCompanions: () => ({ data: computed(() => h.companions) }),
    useUpdateCompanion: () => ({ mutateAsync: h.updateCompanion }),
  };
});
vi.mock("@/composables/party/useRollsAtTheRoll", async () => {
  const { testRolls } = await import("@/test/characterRolls");
  return {
    useRollsAtTheRoll: () => async (_m: unknown, roll: (r: unknown) => Promise<unknown>) => {
      h.grantsRead();
      return roll(testRolls({ id: "pm-1" }, { features: h.features as never }));
    },
  };
});

vi.mock("@/composables/encounters/useEncounterLive", async () => {
  const { ref } = await import("vue");
  h.live = ref({ id: "enc-1", is_running: true, current_round: 1, active_combatant_index: 0, combatants_live: [], location_id: "loc-1" });
  return { liveState: h.live };
});
vi.mock("@/composables/locations/useLocations", async () => {
  const { computed } = await import("vue");
  return {
    usePlayerVisibleLocation: (id: { value: string }) => ({
      data: computed(() => (id.value ? (h.places[id.value] ?? null) : undefined)),
      isError: computed(() => false),
      isLoading: computed(() => false),
    }),
  };
});
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2024" } }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: h.promptRoll }) }));
vi.mock("@/composables/party/useParty", async () => {
  const { ref } = await import("vue");
  return { useParty: () => ({ data: ref([{ id: "pm-1" }]) }), useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) };
});
vi.mock("@/composables/npcs/useNpcs", async () => {
  const { ref } = await import("vue");
  return { useSharedNpcs: () => ({ data: ref([]) }) };
});
vi.mock("@/composables/encounters/useTurnTimerConfig", async () => {
  const { ref } = await import("vue");
  return { useTurnTimerConfig: () => ({ turnTimerSeconds: ref(0), turnResetKey: ref(0) }) };
});
vi.mock("@/composables/player/usePlayerCombatPrefs", async () => {
  const { ref } = await import("vue");
  return { usePlayerCombatPrefs: () => ({ turnAudioEnabled: ref(false) }) };
});
vi.mock("@/composables/player/useTurnChime", () => ({ useTurnChime: () => ({ playTurnChime: vi.fn() }) }));
vi.mock("@/composables/useScreenShake", async () => {
  const { ref } = await import("vue");
  return { useScreenShake: () => ({ isShaking: ref(false), triggerShake: vi.fn() }) };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: h.memberId }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: null, activeCampaignId: "c1" }) }));

const Button = defineComponent({ props: ["to", "label"], template: `<a :href="to">{{ label }}</a>` });
const Plain = defineComponent({ template: `<div />` });

function mountPanel() {
  return mount(PlayerEncounterPanel, {
    global: {
      stubs: {
        AppButton: Button,
        PartyMemberLightbox: Plain,
        EncounterCombatantList: Plain,
        PlayerNpcLightbox: Plain,
        EncounterCombatantLightbox: Plain,
        TurnTimer: Plain,
      },
    },
  });
}

const calibration = { cells_per_image_width: 20, origin_x_pct: 0, origin_y_pct: 0 };
/** A place as the player's read returns it: no map unless it is given one. */
function place(over: Record<string, unknown>) {
  return {
    id: "loc-1", location_type: "dungeon", parent_id: null, is_battle_map: false, map_url: null, grid_calibration: null,
    map_layer_url: null, map_layer_stand_url: null, map_layer_stand_live_url: null, map_layer_calibration: null,
    plan_size: null, map_live: null, ...over,
  };
}

beforeEach(() => {
  h.memberId = null;
  h.companions = [];
  h.updateCompanion.mockReset();
  h.promptRoll.mockReset();
  h.features = [];
  h.grantsRead.mockClear();
  h.places = { "loc-1": place({ map_url: "map.png", grid_calibration: calibration }) };
});

describe("the View battle map entry", () => {
  it("shows on a calibrated grid even though the site is not flagged as a battle map (#1125 decision 14)", () => {
    expect(mountPanel().text()).toContain("View battle map");
  });

  it("is not hidden below md: a phone gets it too", () => {
    // jsdom has no stylesheet, so the only way a phone loses the entry is a `hidden` utility on it.
    expect(mountPanel().find('a[href="/play/encounter/map"]').classes()).not.toContain("hidden");
  });

  it("stays away until the grid is calibrated, since there is nothing to play on", () => {
    h.places = { "loc-1": place({ map_url: "map.png" }) };
    expect(mountPanel().text()).not.toContain("View battle map");
  });

  it("stays away when the encounter has no location to read", () => {
    h.places = {};
    expect(mountPanel().text()).not.toContain("View battle map");
  });

  it("shows for a fight in a room on its site's plan, whether the room is listed or withheld (#1383)", () => {
    const state = (h.live as { value: object });
    state.value = { ...state.value, location_type: "room", location_parent_id: "site-1" };
    h.places = { "site-1": place({ id: "site-1", map_url: "keep.png", grid_calibration: calibration }) };
    expect(mountPanel().text()).toContain("View battle map"); // the room is withheld: no row for loc-1
    h.places["loc-1"] = place({ location_type: "room", parent_id: "site-1" });
    expect(mountPanel().text()).toContain("View battle map"); // the room is listed, with no map of its own
  });
});

describe("the player's own initiative roll (#1149)", () => {
  function seat(over: Record<string, unknown>) {
    h.memberId = "pm-1";
    (h.live as { value: { current_round: number; combatants_live: unknown[] } }).value = {
      ...(h.live as { value: object }).value,
      current_round: 1,
      // Someone else is acting: a hero still to roll does not hold the turn.
      active_combatant_instance_id: "g1",
      combatants_live: [
        {
          instance_id: "p-pm-1", type: "player", name: "Toddy", faction_id: "f", initiative: null, hp: 10, max_hp: 10,
          ac: "12", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 },
          party_member_id: "pm-1", dex_mod: 2, ...over,
        },
      ],
    } as never;
  }

  it("shows and rolls DEX plus initiative_extra, the +7 the DM's runner rolls, not the DEX modifier alone", async () => {
    // Initiative is a DEX check; the character adds Alert (+3 here) and Jack of All Trades (+2): 2 + 5 = 7.
    seat({ initiative_extra: 5 });
    h.promptRoll.mockResolvedValue(null);
    const w = mountPanel();
    expect(w.text()).toContain("d20 +7 for Toddy");
    await w.findAll("a").find((a) => a.text() === "Roll initiative")?.trigger("click");
    expect(h.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 7, modes: [] }));
    expect(h.grantsRead).toHaveBeenCalledTimes(1);
  });

  it("rolls at disadvantage while Poisoned: a check made with a condition that imposes it (PHB 2014 Poisoned)", async () => {
    seat({ conditions: [{ name: "Poisoned" }] });
    h.promptRoll.mockResolvedValue(null);
    const w = mountPanel();
    await w.findAll("a").find((a) => a.text() === "Roll initiative")?.trigger("click");
    expect(h.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 2, modes: ["disadvantage"] }));
  });

  it("rolls at disadvantage while its own combatant is surprised (SRD 5.2 Surprise)", async () => {
    seat({ surprised: true });
    h.promptRoll.mockResolvedValue(null);
    const w = mountPanel();
    await w.findAll("a").find((a) => a.text() === "Roll initiative")?.trigger("click");
    expect(h.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modes: ["disadvantage"] }));
  });

  it("reads the character's grants when the roll is made, not when the panel opens", () => {
    // Bug caught: the panel, mounted from the layout, started the grants read for the seated character at boot.
    seat({ initiative_extra: 5 });
    mountPanel();
    expect(h.grantsRead).not.toHaveBeenCalled();
  });

  it("a feature's advantage on initiative reaches the prompt beside the conditions' disadvantage", async () => {
    // Bug caught: the player's own initiative was judged by conditions alone, so Feral Instinct and the like never rolled.
    h.features = [{ feature: { id: "fi", name: "Feral Instinct" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "initiative" } }] } }];
    seat({ conditions: [{ name: "Poisoned" }] });
    h.promptRoll.mockResolvedValue(null);
    const w = mountPanel();
    await w.findAll("a").find((a) => a.text() === "Roll initiative")?.trigger("click");
    expect([...h.promptRoll.mock.calls[0][0].modes].sort()).toEqual(["advantage", "disadvantage"]);
  });
});

describe("the saves a turn calls for (#911 wave 7)", () => {
  const save = (trigger: string, ability: string) => ({ kind: "prompt_save", trigger, ability, on_fail: [], dc: [{ kind: "flat", value: 13 }] });
  const hero = (over: Record<string, unknown> = {}) => ({
    instance_id: "p-pm-1", type: "player", name: "Toddy", faction_id: "f", initiative: 15, hp: 10, max_hp: 10, ac: "12", conditions: [],
    curses: [], death_saves: { successes: 0, failures: 0 }, party_member_id: "pm-1", dex_mod: 2, ...over,
  });
  const goblin = { instance_id: "g1", type: "monster", name: "Goblin", faction_id: "e", initiative: 20, hp: 7, max_hp: 7, ac: "13", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 1, reveal_state: "revealed" };

  function seatAt(activeId: string) {
    h.memberId = "pm-1";
    h.features = [{ feature: { id: "cold", name: "Cold" }, mechanics: { passive: [save("turn_start", "con"), save("turn_end", "wis")] } }];
    (h.live as { value: object }).value = {
      ...(h.live as { value: object }).value,
      current_round: 1, active_combatant_instance_id: activeId, combatants_live: [goblin, hero()],
    } as never;
  }

  // Bug caught: a character's turn saves showed while a goblin was acting, or never showed on its own turn.
  it("lists the start and end saves on the player's own turn, and nothing while someone else acts", async () => {
    seatAt("p-pm-1");
    const own = mountPanel();
    await vi.waitFor(() => expect(own.find("[data-testid=turn-start-saves]").exists()).toBe(true));
    expect(own.get("[data-testid=turn-start-saves]").text()).toContain("Constitution save, DC 13, from Cold");
    expect(own.get("[data-testid=turn-end-saves]").text()).toContain("At the end of this turn");

    seatAt("g1");
    const other = mountPanel();
    await new Promise((r) => setTimeout(r, 20));
    expect(other.find("[data-testid=turn-save-prompts]").exists()).toBe(false);
  });
});

// The switch went out with the lobby (#1437): the player could no longer say, from the fight, whether a companion comes.
describe("the player's say in whether a companion fights", () => {
  const companion = (name: string, over: Record<string, unknown> = {}) => ({
    id: name, name, companion_type: "familiar", owner_party_member_id: "pm-1", combat_ready: true, ...over,
  });
  const button = (w: ReturnType<typeof mountPanel>, label: string) => w.findAll("a").find((a) => a.text() === label);

  function seatWith(live: boolean) {
    h.memberId = "pm-1";
    h.companions = [companion("Biscuit"), companion("Moth", { companion_type: "pet" }), companion("Rex", { owner_party_member_id: "pm-2" })];
    (h.live as { value: unknown }).value = live
      ? { id: "enc-1", is_running: true, current_round: 2, active_combatant_index: 0, combatants_live: [], location_id: "loc-1" }
      : null;
  }

  it.each([true, false])("writes Elsewhere for your own companion, fight running: %s", async (live) => {
    seatWith(live);
    const w = mountPanel();
    await button(w, "Elsewhere")?.trigger("click");
    expect(h.updateCompanion).toHaveBeenCalledWith({ id: "Biscuit", update: { combat_ready: false } });
    // A pet never fights and another player's companion is not yours to bench.
    expect(w.text()).not.toContain("Moth");
    expect(w.text()).not.toContain("Rex");
    // The roster was built when the fight opened: during one, the switch is for the next.
    expect(w.text().includes("For the next fight")).toBe(live);
  });
});

// Bug: the no-encounter block and the companion block were two siblings before `v-else`, so the else paired with the wrong one.
describe("the panel's two states", () => {
  it("shows the companion block with no fight, and the fight's own parts only with one", () => {
    h.memberId = "pm-1";
    h.companions = [{ id: "Biscuit", name: "Biscuit", companion_type: "familiar", owner_party_member_id: "pm-1", combat_ready: true }];
    const live = h.live as { value: unknown };
    const running = { id: "enc-1", is_running: true, current_round: 2, active_combatant_index: 0, combatants_live: [], location_id: "loc-1" };
    live.value = null;
    const idle = mountPanel();
    expect(idle.text()).toContain("No encounter in progress");
    expect(idle.text()).toContain("Biscuit");
    expect(idle.text()).not.toContain("For the next fight");
    live.value = running;
    const fight = mountPanel();
    expect(fight.text()).not.toContain("No encounter in progress");
    expect(fight.text()).toContain("For the next fight");
  });
});
