import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerHearthView from "./PlayerHearthView.vue";

const state = vi.hoisted(() => ({
  linkedPartyMemberId: null as string | null,
  playingAs: false,
  playingAsMemberId: null as string | null,
  isRunning: false,
  partyLoaded: true,
  sessionLoaded: true,
  sessionFailed: false,
  calendarId: "faerun" as string | null,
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
  useParty: () => ({
    data: ref(state.partyLoaded ? [{ id: "pm-1", name: "Wren Ashdown" }] : undefined),
    isError: ref(false),
  }),
}));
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
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({}) }));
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
] as const;

function mountView() {
  return mount(PlayerHearthView, {
    global: { stubs: { HearthLevelToSpend: true, ...Object.fromEntries(SECTIONS.map((name) => [name, { template: `<div data-section="${name}" />` }])) } },
  });
}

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

  it("switches to the at-the-table sections the moment the session runs", () => {
    state.linkedPartyMemberId = "pm-1";
    state.isRunning = true;
    expect(sections(mountView()).sort()).toEqual(
      ["CharacterCaretakingNotice", "HearthTableQuestions", "HearthChecks", "HearthLiveBanner", "HearthQuickNote", "HearthRightNow", "HearthSpellcasting", "HearthVitals", "HearthWaiting", "HearthWhileAway"].sort(),
    );
  });

  it("reads at the table as vitals, spellcasting, checks, then waiting, right now, session notes", () => {
    state.linkedPartyMemberId = "pm-1";
    state.isRunning = true;
    expect(sections(mountView())).toEqual([
      "HearthLiveBanner", "CharacterCaretakingNotice", "HearthTableQuestions", "HearthWhileAway", "HearthVitals", "HearthSpellcasting", "HearthChecks", "HearthWaiting", "HearthRightNow", "HearthQuickNote",
    ]);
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
