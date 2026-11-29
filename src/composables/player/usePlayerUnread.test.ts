import { describe, expect, it, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  quests: [] as unknown[],
  puzzles: [] as unknown[],
  notes: [] as unknown[],
  noticeBoards: [] as unknown[],
  lore: [] as { entry: { id: string; title: string }; latestAt: string }[],
  backstories: [] as { entry: { id: string }; memberId: string; latestDmAt: string | null }[],
  told: { onlyMine: [] as { id: string; revealed_at: string | null }[], known: [] as { id: string; revealed_at: string | null }[], revealed: [] as { id: string; revealed_at: string | null }[] },
  newIds: new Set<string>(),
  readAt: new Map<string, string>(),
  unread: [] as { kind: "npc" | "location" | "handout"; entity_id: string; revealed_at: string; read_at: string | null; title: string | null }[],
  markerCalls: [] as (readonly string[])[],
  questions: [] as { id: string; closed_at: string | null; mode: string; exclusive: boolean }[],
  questionAnswers: [] as { question_id: string; user_id: string; option_id: string | null }[],
}));

vi.mock("@/composables/quests/useQuests", async () => {
  const { ref: r } = await import("vue");
  return { usePlayerVisibleQuests: () => ({ data: r(state.quests) }) };
});
vi.mock("@/composables/dungeon-features/usePuzzles", async () => {
  const { ref: r } = await import("vue");
  return { usePlayerVisiblePuzzles: () => ({ data: r(state.puzzles) }) };
});
vi.mock("@/composables/notes/useNotes", async () => {
  const { ref: r } = await import("vue");
  return { usePlayerVisibleNotes: () => ({ data: r(state.notes) }) };
});
vi.mock("@/composables/noticeBoards/usePlayerNoticeBoards", async () => {
  const { ref: r } = await import("vue");
  return { usePlayerNoticeBoards: () => ({ data: r(state.noticeBoards) }) };
});
vi.mock("@/composables/canon/usePlayerCanon", async () => {
  const { ref: r } = await import("vue");
  return { usePlayerCanon: () => ({ world: r({ onlyMine: state.told.onlyMine, known: state.told.known, revealed: state.told.revealed, lore: state.lore, backstories: state.backstories }) }) };
});
vi.mock("@/composables/canon/useMyStory", async () => {
  const { computed: c } = await import("vue");
  return { useMyMemberId: () => c(() => "m-me") };
});
vi.mock("@/composables/player/useReadItems", () => ({
  useReadMarkers: (types: readonly string[]) => {
    state.markerCalls.push(types);
    return {
      isNew: (type: string, id: string, updatedAt?: string) => {
        const readAt = state.readAt.get(`${type}:${id}`);
        if (readAt !== undefined) return updatedAt !== undefined && updatedAt > readAt;
        return state.newIds.has(`${type}:${id}`);
      },
    };
  },
}));
vi.mock("@/composables/player/useMyUnread", async () => {
  const { ref: r } = await import("vue");
  return { useMyUnread: () => ({ data: r(state.unread) }) };
});

vi.mock("@/composables/tableQuestions/useTableQuestions", async () => {
  const { ref: r } = await import("vue");
  return {
    useTableQuestions: () => ({ data: r(state.questions) }),
    useTableQuestionAnswers: () => ({ data: r(state.questionAnswers) }),
  };
});
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "me" } }) }));

import { anyUnread, collectUnreadItems, usePlayerUnread } from "./usePlayerUnread";

beforeEach(() => {
  state.quests = [];
  state.puzzles = [];
  state.notes = [];
  state.noticeBoards = [];
  state.lore = [];
  state.backstories = [];
  state.told = { onlyMine: [], known: [], revealed: [] };
  state.newIds = new Set();
  state.readAt = new Map();
  state.unread = [];
  state.markerCalls = [];
  state.questions = [];
  state.questionAnswers = [];
});

describe("anyUnread", () => {
  it("is false for nothing and for an undefined list", () => {
    expect(anyUnread(undefined, () => true)).toBe(false);
    expect(anyUnread([], () => true)).toBe(false);
  });
  it("is true when any item is new", () => {
    const items = [{ id: "a", updated_at: "x" }, { id: "b", updated_at: "x" }];
    expect(anyUnread(items, (id) => id === "b")).toBe(true);
    expect(anyUnread(items, () => false)).toBe(false);
  });
});

describe("usePlayerUnread", () => {
  it("is quiet when everything is read", () => {
    const { journal, unreadPaths } = usePlayerUnread();
    expect(journal.value).toBe(false);
    expect(unreadPaths.value).toEqual([]);
  });

  it("lights the Journal and the section a shared handout arrives in", () => {
    state.unread = [{ kind: "handout", entity_id: "h1", revealed_at: "2026-10-01T00:00:00Z", read_at: null, title: "Map" }];
    const { sections, journal, unreadPaths } = usePlayerUnread();
    expect(sections.value).toEqual({ quests: false, puzzles: false, handouts: true, dmNotes: false, noticeBoards: false, world: false, story: false });
    expect(journal.value).toBe(true);
    expect(unreadPaths.value).toEqual(["/play/journal"]);
  });

  it("lights the Journal when a revealed notice board is new, and not when it is read", () => {
    state.noticeBoards = [{ id: "b1", name: "The Rusty Flagon's board", updated_at: "2026-10-15" }];
    expect(usePlayerUnread().journal.value).toBe(false);
    state.newIds = new Set(["notice_board:b1"]);
    const { sections, journal, isNoticeBoardNew } = usePlayerUnread();
    expect(sections.value.noticeBoards).toBe(true);
    expect(journal.value).toBe(true);
    expect(isNoticeBoardNew("b1", "2026-10-15")).toBe(true);
  });

  it("ignores a shared quest that the Quest Log does not list", () => {
    state.quests = [{ id: "q1", status: "undiscovered", updated_at: "2026-10-01" }];
    state.newIds.add("quest:q1");
    expect(usePlayerUnread().sections.value.quests).toBe(false);
    state.quests = [{ id: "q2", status: "active", updated_at: "2026-10-01" }];
    state.newIds.add("quest:q2");
    expect(usePlayerUnread().sections.value.quests).toBe(true);
  });

  // Fails if the nav badge ignores told truths: the tab's own dot lit (canon_told) while the badge stayed dark.
  it("lights the World badge for a told truth or a revealed secret the tab has not shown yet, and not for one it has or one never told", () => {
    state.told = { onlyMine: [], known: [{ id: "t1", revealed_at: "2026-11-20" }, { id: "t0", revealed_at: null }], revealed: [{ id: "s1", revealed_at: "2026-11-21" }] };
    expect(usePlayerUnread().sections.value.world).toBe(false);
    state.newIds.add("canon_told:t0");
    expect(usePlayerUnread().sections.value.world).toBe(false);
    state.newIds.add("canon_told:s1");
    expect(usePlayerUnread().sections.value.world).toBe(true);
    expect(usePlayerUnread().journal.value).toBe(true);
  });

  it("lights the Journal's World tab when a passage was told after the player last opened the lore", () => {
    state.lore = [{ entry: { id: "l1", title: "The Fall of the Bakers' Guild" }, latestAt: "2026-11-02" }];
    expect(usePlayerUnread().sections.value.world).toBe(false);
    state.newIds.add("canon_lore:l1");
    const { sections, unreadPaths } = usePlayerUnread();
    expect(sections.value.world).toBe(true);
    expect(unreadPaths.value).toEqual(["/play/journal"]);
  });

  // Bug this guards: My story lighting the Journal for a passage the player wrote themselves, or for someone else's
  // shared backstory, so the dot promised news the tab did not hold.
  it("lights My story for a passage the DM told this player, and not for another character's backstory or one never told", () => {
    state.backstories = [{ entry: { id: "b-other" }, memberId: "m-other", latestDmAt: "2026-11-05" }, { entry: { id: "b-mine" }, memberId: "m-me", latestDmAt: null }];
    state.newIds = new Set(["canon_backstory:b-other", "canon_backstory:b-mine"]);
    expect(usePlayerUnread().sections.value.story).toBe(false);
    state.backstories = [{ entry: { id: "b-mine" }, memberId: "m-me", latestDmAt: "2026-11-05" }];
    const { sections, unreadPaths } = usePlayerUnread();
    expect(sections.value.story).toBe(true);
    expect(sections.value.world).toBe(false);
    expect(unreadPaths.value).toEqual(["/play/journal"]);
    state.newIds = new Set();
    expect(usePlayerUnread().sections.value.story).toBe(false);
  });

  it("lights The World, not DM Notes, for a new shared session note, and the reverse for a plain note", () => {
    state.notes = [{ id: "n1", updated_at: "2026-11-02", session_id: "s1" }];
    state.newIds.add("note:n1");
    let { sections } = usePlayerUnread();
    expect(sections.value.world).toBe(true);
    expect(sections.value.dmNotes).toBe(false);
    state.notes = [{ id: "n2", updated_at: "2026-11-02", session_id: null }];
    state.newIds = new Set(["note:n2"]);
    ({ sections } = usePlayerUnread());
    expect(sections.value.world).toBe(false);
    expect(sections.value.dmNotes).toBe(true);
  });

  it("keeps entity types apart", () => {
    state.puzzles = [{ id: "p1", updated_at: "2026-10-01" }];
    state.notes = [{ id: "p1", updated_at: "2026-10-01", session_id: null }];
    state.newIds.add("note:p1");
    const { sections } = usePlayerUnread();
    expect(sections.value.puzzles).toBe(false);
    expect(sections.value.dmNotes).toBe(true);
  });
});

describe("people, places and handouts revealed to the player (get_my_unread)", () => {
  const row = (kind: "npc" | "location" | "handout", id: string, revealed_at: string, title: string | null = null) => ({ kind, entity_id: id, revealed_at, read_at: null, title });

  // Fails if a path ignores the unread set (a revealed NPC with no dot anywhere) or lights the wrong path.
  it("lights People for a person, Atlas for a place and the Journal for a handout, each only its own", () => {
    state.unread = [row("npc", "n1", "2026-11-20T10:00:00Z")];
    expect(usePlayerUnread().unreadPaths.value).toEqual(["/play/party"]);
    state.unread = [row("location", "l1", "2026-11-20T10:00:00Z")];
    expect(usePlayerUnread().unreadPaths.value).toEqual(["/play/atlas"]);
    state.unread = [row("handout", "h1", "2026-11-20T10:00:00Z", "Map")];
    expect(usePlayerUnread().unreadPaths.value).toEqual(["/play/journal"]);
  });

  // Fails if the handout dot is still judged from updated_at against the marker: a handout the DM edited after the
  // player read it would light again, though the server (the unread set) says it is read.
  it("does not light a handout the DM edited after it was read, because it is not in the unread set", () => {
    state.readAt.set("handout:h1", "2026-11-01T00:00:00Z");
    expect(usePlayerUnread().sections.value.handouts).toBe(false);
    expect(usePlayerUnread().items.value).toEqual([]);
  });

  // Fails if the Hearth list leaves them out, links somewhere the player cannot open them from, or loses the handout's title.
  it("lists the set for the Hearth with a link to each, newest first, the handout under its title", () => {
    state.unread = [row("npc", "n1", "2026-11-20T10:00:00Z"), row("location", "l1", "2026-11-21T10:00:00Z"), row("handout", "h1", "2026-11-19T10:00:00Z", "The torn map")];
    const { items } = usePlayerUnread();
    expect(items.value.map((i) => [i.kind, i.id, i.title, i.to])).toEqual([
      ["location", "l1", "A new place", { name: "play-atlas", query: { open: "l1" } }],
      ["npc", "n1", "Someone new", { name: "play-party", query: { npc: "n1" } }],
      ["handout", "h1", "The torn map", { name: "play-handout", params: { id: "h1" } }],
    ]);
  });
});

describe("a question waiting on the player (#1212)", () => {
  it("dots the Hearth for an open question this player has not answered, and keeps the Journal dot", () => {
    state.questions = [{ id: "q1", closed_at: null, mode: "pick", exclusive: false }];
    state.questionAnswers = [{ question_id: "q1", user_id: "someone-else", option_id: "o1" }];
    state.unread = [{ kind: "handout", entity_id: "h1", revealed_at: "2026-10-01T00:00:00Z", read_at: null, title: "Map" }];
    expect(usePlayerUnread().unreadPaths.value).toEqual(["/play", "/play/journal"]);
  });

  it("does not dot the Hearth for a closed question this player never answered", () => {
    // The read is every question (shared with the Hearth's section), so a closed one is in it.
    state.questions = [{ id: "q1", closed_at: "2026-11-16T10:00:00Z", mode: "vote", exclusive: false }];
    state.questionAnswers = [];
    expect(usePlayerUnread().unreadPaths.value).toEqual([]);
  });

  it("does not dot the Hearth once this player has answered", () => {
    state.questions = [{ id: "q1", closed_at: null, mode: "pick", exclusive: false }];
    state.questionAnswers = [{ question_id: "q1", user_id: "me", option_id: "o1" }];
    expect(usePlayerUnread().unreadPaths.value).toEqual([]);
  });
});

describe("unread items", () => {
  it("lists the same things the section dots count, newest first, with routes", () => {
    state.quests = [
      { id: "q1", title: "Quest", status: "active", updated_at: "2026-10-02" },
      { id: "q0", title: "Hidden", status: "undiscovered", updated_at: "2026-10-09" },
    ];
    // The "read-*" entries are already read, so they must not be listed.
    state.puzzles = [
      { id: "p1", name: "Riddle", updated_at: "2026-10-03" },
      { id: "read-p", name: "Solved", updated_at: "2026-10-12" },
    ];
    state.unread = [{ kind: "handout", entity_id: "h1", revealed_at: "2026-10-04", read_at: null, title: "Map" }];
    state.notes = [
      { id: "n1", title: "Rumour", updated_at: "2026-10-01", session_id: null },
      { id: "c1", title: "Session 3", updated_at: "2026-10-07", session_id: "s3" },
      { id: "read-n", title: "Old rumour", updated_at: "2026-10-12" },
    ];
    state.noticeBoards = [{ id: "b1", name: "The Rusty Flagon's board", updated_at: "2026-10-05" }];
    state.lore = [{ entry: { id: "l1", title: "The Fall of the Bakers' Guild" }, latestAt: "2026-10-06" }];
    state.backstories = [{ entry: { id: "b1" }, memberId: "m-me", latestDmAt: "2026-10-08" }];
    state.newIds = new Set(["quest:q1", "quest:q0", "puzzle:p1", "note:n1", "note:c1", "notice_board:b1", "canon_lore:l1", "canon_backstory:b1"]);
    const { items, sections } = usePlayerUnread();
    expect(items.value.map((i) => i.id)).toEqual(["b1", "c1", "l1", "h1", "p1", "q1", "n1"]);
    expect(items.value[0].to).toEqual({ name: "play-journal", query: { tab: "story" } });
    expect(items.value[1].to).toEqual({ name: "play-journal", query: { tab: "world" } });
    expect(items.value[1].kind).toBe("chronicle");
    expect(items.value[3].to).toEqual({ name: "play-handout", params: { id: "h1" } });
    expect(items.value[5].to).toEqual({ name: "play-quest-detail", params: { id: "q1" } });
    expect(items.value[4].to).toEqual({ name: "play-journal", query: { tab: "puzzles" } });
    expect(items.value[6].to).toEqual({ name: "play-journal", query: { tab: "dm-notes" } });
    expect(Object.values(sections.value).every(Boolean)).toBe(true);
  });

  it("is empty when everything is read, and tolerates undefined lists", () => {
    const never = () => false;
    expect(
      collectUnreadItems({ quests: undefined, puzzles: undefined, notes: undefined, lore: undefined, isNew: { quest: never, puzzle: never, note: never, lore: never, chronicle: never, story: never } }),
    ).toEqual([]);
  });
});
