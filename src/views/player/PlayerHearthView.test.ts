import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia, type Pinia } from "pinia";
import { nextTick, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerHearthView from "./PlayerHearthView.vue";
import { usePlayerUiStore } from "@/stores/ui/player";

const state = vi.hoisted(() => ({
  linkedPartyMemberId: null as string | null,
  playingAs: false,
  playingAsMemberId: null as string | null,
  isRunning: false,
  partyLoaded: true,
  sessionLoaded: true,
  sessionFailed: false,
  calendarId: "faerun" as string | null,
  classes: undefined as Record<string, unknown>[] | undefined,
  beast: null as { name: string } | null,
  restCalled: null as string | null,
  isMobile: false,
}));
let pinia: Pinia;

/** What the view handed the turn's hooks, and what they hand back. */
const turn = vi.hoisted(() => ({
  rollsMember: [] as Array<() => unknown>,
  featuresMember: [] as Array<() => unknown>,
  projectionEnabled: [] as Array<() => boolean | undefined>,
  party: null as null | { value: unknown },
}));
const appUi = vi.hoisted(() => ({ playerCampaignsOpen: false }));

vi.mock("@/composables/useBreakpoint", async () => {
  const { computed } = await import("vue");
  return { useIsMobile: () => computed(() => state.isMobile) };
});
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => appUi }));
vi.mock("@/composables/party/useCharacterRolls", async () => {
  const { ref: makeRef } = await import("vue");
  return {
    useCharacterRolls: (member: { value: unknown }) => {
      turn.rollsMember.push(() => member.value);
      const lastRoll = makeRef<unknown>(null);
      return { rolls: {}, lastRoll, onChildRoll: (r: unknown) => { lastRoll.value = r; }, beastMonster: makeRef(state.beast) };
    },
  };
});
vi.mock("@/composables/features/useCharacterFeatures", () => ({
  useCharacterFeatures: (member: { value: unknown }) => {
    turn.featuresMember.push(() => member.value);
    return {};
  },
}));
vi.mock("@/composables/items/useItems", () => ({
  usePlayerItemProjection: (options: () => { enabled?: boolean }) => {
    turn.projectionEnabled.push(() => options().enabled);
    return {};
  },
}));
vi.mock("@/stores/calendar", async () => {
  const { getCalendarAdapter } = await import("@/settings/index");
  return { useCalendarStore: () => ({ get adapter() { return getCalendarAdapter(state.calendarId); } }) };
});

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ linkedPartyMemberId: state.linkedPartyMemberId }),
}));
vi.mock("@/aiTable/public/table", () => ({
  useTableUiStore: () => ({
    get playingAs() { return state.playingAs; },
    get playingAsMemberId() { return state.playingAsMemberId; },
  }),
}));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaignId: "campaign-1", activeCampaign: { name: "The Southern Road" } }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => {
    const data = ref(state.partyLoaded ? [{ id: "pm-1", name: "Wren Ashdown", rest_called: state.restCalled }] : undefined);
    turn.party = data;
    return { data, isError: ref(false) };
  },
}));
// Loaded on demand, so it is replaced at the module rather than stubbed by name.
vi.mock("@/components/player/hearth/HearthRestCard.vue", async () => {
  const { h } = await import("vue");
  return { __esModule: true, default: { render: () => h("div", { "data-section": "HearthRestCard" }) } };
});
// The surface reads the active party; here it is the same fixture as useParty.
vi.mock("@/composables/party/useActiveParty", async () => ({
  useActiveParty: (await import("@/composables/party/useParty")).useParty,
}));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  usePlayerSessionState: () => ({
    data: ref(
      state.sessionLoaded
        ? { isRunning: state.isRunning, startedAt: state.isRunning ? "2026-10-05T19:00:00Z" : null, sessionId: null, number: null, title: null }
        : undefined,
    ),
    isError: ref(state.sessionFailed),
  }),
}));

// The view starts the sections' reads early (see the comment in the view); these
// are the hooks it hoists, stubbed so the test needs no query client.
const hoisted = vi.hoisted(() => ({ recentNotesEnabled: [] as Array<() => boolean> }));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({}) }));
vi.mock("@/composables/calendar/useCalendarEvents", () => ({ usePlayerCalendarEventsRange: () => ({}) }));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({
  useAllSessionAvailability: () => ({}),
  useSessionCadence: () => ({}),
  useSessionAbsences: () => ({}),
}));
vi.mock("@/composables/sessions/usePlayerSessions", () => ({ usePlayerSessions: () => ({}) }));
vi.mock("@/composables/notes/useMyRecentNotes", () => ({
  useMyRecentNotes: (_limit: number, enabled: () => boolean) => hoisted.recentNotesEnabled.push(enabled),
}));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({}) }));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({ useMemberGrants: () => ({}) }));
vi.mock("@/composables/party/useCharacterClasses", async () => {
  const { ref: makeRef } = await import("vue");
  return { useCharacterClasses: () => ({ data: makeRef(state.classes) }) };
});
vi.mock("@/composables/quests/useQuestFlow", () => ({ usePlayerQuestBeats: () => ({}) }));
vi.mock("@/composables/quests/useQuests", () => ({ usePlayerVisibleQuests: () => ({}) }));

const SECTIONS = [
  "HearthFirstVisit",
  "HearthDateStrip",
  "HearthCharacterCard",
  "HearthNextSession",
  "HearthNewForYou",
  "HearthQuests",
  "HearthNotes",
  "HearthLiveBanner",
  "HearthVitals",
  "HearthSpellcasting",
  "HearthChecks",
  "HearthWaiting",
  "HearthRightNow",
  "HearthQuickNote",
  "HearthWhileAway",
  "CharacterCaretakingNotice",
  "HearthTableQuestions",
  "HearthAttacks",
  "HearthFeatures",
] as const;

function mountView() {
  const stubs: Record<string, unknown> = Object.fromEntries(SECTIONS.map((name) => [name, { template: `<div data-section="${name}" />` }]));
  stubs.HearthWaiting = { template: `<div data-section="HearthWaiting"><slot name="cards" /></div>` };
  stubs.HearthVitals = {
    emits: ["roll"],
    template: `<button data-section="HearthVitals" @click="$emit('roll', { label: 'Poisoned', dice: 4, modifier: 0, total: 4 })" />`,
  };
  stubs.RollToast = { props: ["result"], template: `<p data-testid="toast">{{ result?.label }}</p>` };
  return mount(PlayerHearthView, { global: { plugins: [pinia], stubs: { HearthLevelToSpend: true, ...stubs } } });
}

/** The session board and the rest card are loaded on demand: wait for their chunks, then for the render. */
async function settle() {
  // Twice: the board's chunk asks for the rest card's.
  for (let i = 0; i < 2; i++) {
    await vi.dynamicImportSettled();
    await flushPromises();
  }
}

async function mountAtTheTable() {
  state.linkedPartyMemberId = "pm-1";
  state.isRunning = true;
  const wrapper = mountView();
  await settle();
  return wrapper;
}

const FIGHTER = { class_name: "Fighter", subclass_name: "Battle Master", levels: 4, is_primary: true, sort_order: 0 };

function sections(wrapper: ReturnType<typeof mountView>): string[] {
  return wrapper.findAll("[data-section]").map((el) => el.attributes("data-section") ?? "");
}

describe("PlayerHearthView", () => {
  beforeEach(() => {
    state.linkedPartyMemberId = null;
    state.playingAs = false;
    state.playingAsMemberId = null;
    state.isRunning = false;
    state.partyLoaded = true;
    state.sessionLoaded = true;
    state.sessionFailed = false;
    state.calendarId = "faerun";
    state.classes = undefined;
    state.beast = null;
    state.restCalled = null;
    state.isMobile = false;
    pinia = createPinia();
    setActivePinia(pinia);
    turn.rollsMember.length = 0;
    turn.featuresMember.length = 0;
    turn.projectionEnabled.length = 0;
    appUi.playerCampaignsOpen = false;
  });

  it("starts the player's own notes read early only outside playing a character", () => {
    hoisted.recentNotesEnabled.length = 0;
    mountView();
    expect(hoisted.recentNotesEnabled).toHaveLength(1);
    state.playingAs = false;
    expect(hoisted.recentNotesEnabled[0]!()).toBe(true);
    state.playingAs = true;
    expect(hoisted.recentNotesEnabled[0]!()).toBe(false);
  });

  it("shows a loader, not the first-visit page, while a linked player's party is still loading", () => {
    state.linkedPartyMemberId = "pm-1";
    state.partyLoaded = false;
    const wrapper = mountView();
    expect(sections(wrapper)).toEqual([]);
    expect(wrapper.text()).not.toContain("Select a character");
  });

  it("holds the between-sessions page back until the session state has loaded", () => {
    state.linkedPartyMemberId = "pm-1";
    state.sessionLoaded = false;
    expect(sections(mountView())).toEqual([]);
  });

  it("falls back to the between-sessions page, not the table, when the session state cannot be read", () => {
    state.linkedPartyMemberId = "pm-1";
    state.sessionLoaded = false;
    state.sessionFailed = true;
    const names = sections(mountView());
    expect(names).toContain("HearthNextSession");
    expect(names).not.toContain("HearthLiveBanner");
  });

  it("names the campaign", () => {
    expect(mountView().find("h1").text()).toBe("The Southern Road");
  });

  it("shows only the first-visit page to a player with no character", () => {
    expect(sections(mountView())).toEqual(["HearthFirstVisit"]);
  });

  it("shows the between-sessions sections when a character is linked and no session is running", () => {
    state.linkedPartyMemberId = "pm-1";
    expect(sections(mountView()).sort()).toEqual(
      ["CharacterCaretakingNotice", "HearthTableQuestions", "HearthCharacterCard", "HearthDateStrip", "HearthNewForYou", "HearthNextSession", "HearthNotes", "HearthQuests", "HearthWhileAway"].sort(),
    );
  });

  // #1437 y7: a campaign with no calendar showed players "1 Month 1" on the Hearth.
  it("leaves the date out until the DM has chosen a calendar", () => {
    state.linkedPartyMemberId = "pm-1";
    state.calendarId = null;
    const names = sections(mountView());
    expect(names).not.toContain("HearthDateStrip");
    expect(names).toContain("HearthCharacterCard");
  });

  // #1437 y2, the Hearth frame: the phone reads in the order of a turn, not vitals and eighteen skills first.
  it("reads at the table in the order of a turn, the eighteen skills after what a player does with their turn",  async () => {
    state.restCalled = "short";
    const wrapper = await mountAtTheTable();
    expect(sections(wrapper)).toEqual([
      "HearthLiveBanner", "CharacterCaretakingNotice", "HearthTableQuestions",
      "HearthWaiting", "HearthRestCard", "HearthWhileAway", "HearthVitals",
      "HearthAttacks", "HearthFeatures", "HearthSpellcasting", "HearthChecks",
      "HearthRightNow", "HearthQuickNote",
    ]);
  });

  // y3: a rest the DM calls between sessions would have no card to take it on.
  it("puts a called rest first between sessions", async () => {
    state.linkedPartyMemberId = "pm-1";
    state.restCalled = "long";
    const wrapper = mountView();
    await settle();
    expect(sections(wrapper)[0]).toBe("HearthRestCard");
  });

  // The call clears as the rest is taken; the card still has the saves and recharged items to show.
  it("keeps the rest card mounted after the call it answered has cleared", async () => {
    state.linkedPartyMemberId = "pm-1";
    state.restCalled = "long";
    const wrapper = mountView();
    await settle();
    turn.party!.value = [{ id: "pm-1", name: "Wren Ashdown", rest_called: null }];
    await settle();
    expect(sections(wrapper)).toContain("HearthRestCard");
  });

  it("leaves the character's features out in a beast form, as the Combat tab does",  async () => {
    state.beast = { name: "Brown Bear" };
    const names = sections(await mountAtTheTable());
    expect(names).toContain("HearthAttacks");
    expect(names).not.toContain("HearthFeatures");
  });

  it("asks for no rolls, features or attack items between sessions, and does at the table", async () => {
    state.linkedPartyMemberId = "pm-1";
    mountView();
    await settle();
    expect(turn.rollsMember).toHaveLength(0);
    expect(turn.featuresMember).toHaveLength(0);
    expect(turn.projectionEnabled).toHaveLength(0);
    await mountAtTheTable();
    expect(turn.rollsMember[0]!()).toMatchObject({ id: "pm-1" });
    expect(turn.featuresMember[0]!()).toMatchObject({ id: "pm-1" });
    expect(turn.projectionEnabled[0]!()).toBe(true);
  });

  // #1437 y5, TabletFight: "Right now returns when the panel closes"; no frame draws the note away.
  it("drops Right now, and only it, while the encounter panel is open beside the Hearth", async () => {
    const wrapper = await mountAtTheTable();
    usePlayerUiStore().encounterPanelOpen = true;
    await nextTick();
    expect(sections(wrapper)).not.toContain("HearthRightNow");
    expect(sections(wrapper)).toEqual(expect.arrayContaining(["HearthQuickNote", "HearthChecks", "HearthWaiting"]));
    usePlayerUiStore().encounterPanelOpen = false;
    await nextTick();
    expect(sections(wrapper)).toContain("HearthRightNow");
  });

  // Below md the layout draws no aside, though the flag is still set when a fight reaches the player.
  it("keeps Right now on a phone, where an open panel flag puts nothing beside the page", async () => {
    state.isMobile = true;
    usePlayerUiStore().encounterPanelOpen = true;
    expect(sections(await mountAtTheTable())).toContain("HearthRightNow");
  });

  it("shows the toast for a roll a section reports, so a condition's save is not silent", async () => {
    const wrapper = await mountAtTheTable();
    await wrapper.find('[data-section="HearthVitals"]').trigger("click");
    expect(wrapper.find('[data-testid="toast"]').text()).toBe("Poisoned");
  });

  // y8: the campaign name looked like a switcher and did nothing.
  it("opens the campaigns sheet from the campaign name", async () => {
    const wrapper = mountView();
    await wrapper.find("h1 button").trigger("click");
    await nextTick();
    expect(appUi.playerCampaignsOpen).toBe(true);
  });

  // The frame's wording: "Bram, Fighter 4 (Battle Master)".
  it.each([
    ["one class with its level and subclass", [FIGHTER], "Wren Ashdown, Fighter 4 (Battle Master)"],
    ["several classes without doubling their levels", [FIGHTER, { class_name: "Wizard", subclass_name: null, levels: 3, is_primary: false, sort_order: 1 }], "Wren Ashdown, Fighter 4 / Wizard 3"],
    ["a classless character by name alone, with no trailing comma", [], "Wren Ashdown"],
  ])("says who is playing under the campaign name: %s", (_bug, classes, line) => {
    state.linkedPartyMemberId = "pm-1";
    state.classes = classes;
    expect(mountView().find("header p:last-of-type").text()).toBe(line);
  });

  it("keeps a character-less player on the first-visit page even while a session runs", () => {
    state.isRunning = true;
    expect(sections(mountView())).toEqual(["HearthFirstVisit"]);
  });

  it("follows the played character when playing a character", () => {
    state.playingAs = true;
    state.playingAsMemberId = "pm-1";
    expect(sections(mountView())).toContain("HearthCharacterCard");
  });
});
