import { describe, expect, it, vi, beforeEach } from "vitest";
import { nextTick, ref } from "vue";
import type { UnreadRow } from "@/composables/player/useMyUnread";

const h = await vi.hoisted(async () => {
  const { reactive } = await import("vue");
  return reactive({
    unread: undefined as unknown,
    fetching: false,
    updatedAt: 1,
    characters: [] as unknown[],
    partyAt: 0,
    npcs: undefined as unknown,
    npcsFetching: false,
    playingAs: false,
    linked: "m1" as string | null,
  });
});

vi.mock("@/composables/player/useMyUnread", async (importOriginal) => {
  const { computed } = await import("vue");
  return {
    ...(await importOriginal<typeof import("@/composables/player/useMyUnread")>()),
    useMyUnread: () => ({ data: computed(() => h.unread), isFetching: computed(() => h.fetching), dataUpdatedAt: computed(() => h.updatedAt) }),
  };
});
vi.mock("@/composables/sessions/useRecapNote", async () => {
  const { ref: r } = await import("vue");
  return { usePlayerRecapNoteIds: () => ({ recapIds: r(new Set<string>()) }) };
});
vi.mock("@/composables/notes/useNotes", () => ({ usePlayerVisibleNotes: () => ({ data: ref([]) }) }));
vi.mock("@/composables/tableQuestions/useTableQuestions", () => ({ useTableQuestions: () => ({ data: ref([]) }), useTableQuestionAnswers: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/usePlayableCharacters", async () => {
  const { computed } = await import("vue");
  return { usePlayableCharacters: () => ({ characters: computed(() => h.characters) }) };
});
vi.mock("@/composables/party/useParty", async () => {
  const { computed } = await import("vue");
  return { useParty: () => ({ dataUpdatedAt: computed(() => h.partyAt) }) };
});
vi.mock("@/composables/npcs/useNpcs", async () => {
  const { computed } = await import("vue");
  return { useSharedNpcs: () => ({ data: computed(() => h.npcs), isFetching: computed(() => h.npcsFetching) }) };
});
vi.mock("@/composables/locations/useLocations", async () => {
  const { ref: r } = await import("vue");
  return { useSharedLocations: () => ({ data: r(undefined), isFetching: r(false) }) };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/stores/auth", async () => {
  const { reactive } = await import("vue");
  const store = reactive({ get linkedPartyMemberId() { return h.linked; }, user: { id: "me" } });
  return { useAuthStore: () => store };
});
vi.mock("@/aiTable/public/table", async () => {
  const { reactive } = await import("vue");
  const store = reactive({ get playingAs() { return h.playingAs; }, get playingAsMemberId() { return h.playingAs ? "m1" : null; } });
  return { useTableUiStore: () => store };
});
import { effectScope } from "vue";
import { describeArrival, useArrivalCards } from "./useArrivalCards";
import { useArrivals } from "./useArrivals";

const row = (id: string, kind: UnreadRow["kind"] = "npc", at = "2026-12-01T10:00:00Z"): UnreadRow => ({ kind, entity_id: id, revealed_at: at, read_at: null, title: null });
const member = (id: string, unspent: number, level = 4) => ({ kind: "own", member: { id, name: `Hero ${id}`, level, unspent_levels: unspent } });
const mountIt = () => effectScope().run(() => {
  const arrivals = useArrivals();
  return { ...arrivals, cards: useArrivalCards(() => arrivals.queue.value) };
})!;

beforeEach(() => {
  h.unread = undefined;
  h.fetching = false;
  h.updatedAt = 1;
  h.characters = [];
  h.partyAt = Date.now();
  h.npcs = undefined;
  h.npcsFetching = false;
  h.playingAs = false;
  h.linked = "m1";
});

describe("describeArrival", () => {
  const ctx = { notes: [], recapIds: undefined, npcs: undefined, places: undefined };

  // Bug caught: a person the lists cannot name yet made no card at all, or threw.
  it("falls back to the generic title for a person or place it cannot name", () => {
    expect(describeArrival(row("n1"), ctx)?.name).toBe("Someone new");
    expect(describeArrival(row("l1", "location"), ctx)?.name).toBe("A new place");
  });

  // Bug caught: the card showed a portrait the DM had not made player-visible.
  it("takes the picture and the line only from fields the player may see", () => {
    const npc = { id: "n1", name: "Mira Vance", occupation: "Ferrywoman", portrait_url: "p.webp", portrait_focal_point: null, disguise_portrait_url: null, disguise_name: null, is_revealed: true, player_visible_fields: ["name", "occupation"] };
    const hidden = describeArrival(row("n1"), { ...ctx, npcs: [npc] as never });
    expect(hidden).toMatchObject({ name: "Mira Vance", line: "Ferrywoman", imageUrl: null, linkLabel: "Read about Mira Vance" });
    const shown = describeArrival(row("n1"), { ...ctx, npcs: [{ ...npc, player_visible_fields: ["name", "portrait"] }] as never });
    expect(shown).toMatchObject({ imageUrl: "p.webp", line: null });
  });

  // Bug caught: a notice board or a creature, which the Hearth does not list, got no card.
  it("describes a notice board and a discovery, which the Hearth list leaves out", () => {
    expect(describeArrival({ ...row("b1", "notice_board"), title: "The Bounty Wall" }, ctx)).toMatchObject({ name: "The Bounty Wall", to: { name: "play-notice-board" } });
    expect(describeArrival(row("d1", "discovery"), ctx)).toMatchObject({ to: { name: "play-bestiary" } });
  });
});

describe("useArrivals", () => {
  // Bug caught: the backlog at load popped, or a reveal after load did not.
  it("pops only what arrives after the first settled set", async () => {
    h.unread = [row("a")];
    const a = mountIt();
    h.npcs = [{ id: "b", name: "Old Tam", player_visible_fields: ["name"], portrait_url: null, disguise_portrait_url: null, disguise_name: null, is_revealed: true, occupation: null, portrait_focal_point: null }];
    expect(a.cards.value).toEqual([]);
    h.unread = [row("a"), row("b", "npc", "2026-12-01T11:00:00Z")];
    await nextTick();
    expect(a.cards.value.map((c) => c.name)).toEqual(["Old Tam"]);
  });

  // Bug caught: the first answer for a new character was the previous character's cached set, so its backlog popped.
  it("waits for an answer newer than a character switch before baselining", async () => {
    h.unread = [row("a")];
    const a = mountIt();
    h.linked = "m2";
    await nextTick();
    h.unread = [row("a"), row("x")];
    await nextTick();
    expect(a.cards.value).toEqual([]);
  });

  // Bug caught: the DM playing a character was shown cards for what they had just revealed themselves.
  it("shows nothing while the DM plays a character", async () => {
    h.unread = [row("a")];
    const a = mountIt();
    h.playingAs = true;
    await nextTick();
    h.updatedAt = Date.now() + 1000; // a fresh answer, so only the preview guard can keep it quiet
    await nextTick();
    h.updatedAt += 1;
    h.unread = [row("a"), row("b", "handout", "2026-12-01T11:00:00Z")];
    await nextTick();
    expect(a.cards.value).toEqual([]);
    expect(a.levelMoment.value).toBeNull();
  });

  // Bug caught: a refetch in flight delivered the half-settled set as arrivals.
  it("ignores the set while a refetch is in flight", async () => {
    h.unread = [];
    const a = mountIt();
    h.fetching = true;
    h.unread = [row("b", "handout")];
    await nextTick();
    expect(a.cards.value).toEqual([]);
  });

  // Bug caught: a granted level made no moment, and a level held at load made one.
  it("announces a level gained after load, not one already held", async () => {
    h.characters = [member("m1", 1)];
    const a = mountIt();
    expect(a.levelMoment.value).toBeNull();
    h.characters = [member("m1", 2, 6)];
    await nextTick();
    expect(a.levelMoment.value).toEqual({ memberId: "m1", name: "Hero m1", level: 6 });
    a.dismissLevelMoment("m1");
    expect(a.levelMoment.value).toBeNull();
  });

  // Bug caught: the party saved by the last visit taken as the baseline, so a level given while the player was away popped as news.
  it("takes no baseline from the party the last visit saved", async () => {
    h.partyAt = performance.timeOrigin - 60_000;
    h.characters = [member("m1", 0, 4)];
    const a = mountIt();
    h.partyAt = Date.now();
    h.characters = [member("m1", 1, 5)];
    await nextTick();
    expect(a.levelMoment.value).toBeNull();
    h.characters = [member("m1", 2, 6)];
    await nextTick();
    expect(a.levelMoment.value?.level).toBe(6);
  });

  // Bug caught: a character the player only minds was announced as the player's own level.
  it("ignores a character the player is minding", async () => {
    h.characters = [{ kind: "minding", member: { id: "m9", name: "Minded", level: 3, unspent_levels: 0 } }, member("m1", 0)];
    const a = mountIt();
    h.characters = [{ kind: "minding", member: { id: "m9", name: "Minded", level: 4, unspent_levels: 1 } }, member("m1", 0)];
    await nextTick();
    expect(a.levelMoment.value).toBeNull();
  });
});
