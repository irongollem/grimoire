import { shallowMount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import QuestRunContainedTool from "./QuestRunContainedTool.vue";
import type { QuestBeatAttachmentSummary, QuestBeatAttachmentType } from "@/types/quest.types";

const mocks = vi.hoisted(() => ({
  sounds: { value: [{ id: "sound-1", name: "Thunder", category: "effects", source_type: "url", file_url: "thunder.mp3", storage_path: null }] },
  playlists: { value: [] as Array<{ id: string; name: string; playlist_type: "ambient" | "music" }> },
  tracks: { value: [] as Array<Record<string, unknown>> },
  npc: { value: null as Record<string, unknown> | null },
  faction: { value: null as Record<string, unknown> | null },
  monster: { value: undefined as { monster: Record<string, unknown>; isShared: boolean } | undefined },
  note: { value: undefined as Record<string, unknown> | undefined },
  handout: { value: undefined as Record<string, unknown> | undefined },
  handoutChapters: { value: [{ id: "ch-1" }] as Array<{ id: string }> },
  handoutChapter: { value: undefined as Record<string, unknown> | undefined },
  chapterRequested: { value: "" },
  soundEnabled: null as (() => boolean) | null,
  playlistEnabled: null as (() => boolean) | null,
  monsterId: { value: "" },
  noteId: { value: "" },
  handoutId: { value: "" },
  requestAudioCue: vi.fn(),
  releaseAudioTheme: vi.fn(),
  triggerForPlaylist: vi.fn<(id: string) => { sourceId: string } | null>(() => null),
  promptRoll: vi.fn(),
  itemOptions: null as null | (() => { enabled: boolean }),
}));

vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: [{ id: "pm-1" }, { id: "pm-2" }] } }) }));
// The surface reads the active party; here it is the same fixture as useParty.
vi.mock("@/composables/party/useActiveParty", async () => ({
  useActiveParty: (await import("@/composables/party/useParty")).useParty,
}));
const hotkeys = vi.hoisted(() => ({ calls: [] as Array<Array<{ combo: string; handler: () => void }>> }));
vi.mock("@/composables/useHotkeys", () => ({ useHotkeys: (list: Array<{ combo: string; handler: () => void }>) => { hotkeys.calls.push(list); } }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpc: () => ({ data: mocks.npc }) }));
vi.mock("@/composables/factions/useFactions", () => ({ useFaction: () => ({ data: mocks.faction }) }));
vi.mock("@/composables/items/useItemsByIds", () => ({ useItemsByIds: (_ids: unknown, options: () => { enabled: boolean }) => {
  mocks.itemOptions = options;
  return { data: { value: new Map() } };
} }));
vi.mock("@/composables/monsters/useMonsters", () => ({ useResolvedMonster: (id: { value: string }) => {
  mocks.monsterId = id;
  return { data: mocks.monster };
} }));
vi.mock("@/composables/notes/useNotes", () => ({ useNote: (id: { value: string }) => {
  mocks.noteId = id;
  return { data: mocks.note, isLoading: { value: false } };
} }));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({ useScriptoriumDocument: (id: { value: string }) => {
  mocks.handoutId = id;
  return { data: mocks.handout, isLoading: { value: false } };
} }));
vi.mock("@/scriptorium/public/composables/useScriptoriumChapters", () => ({
  useBookChapterList: () => ({ data: mocks.handoutChapters }),
  useScriptoriumChapter: (id: { value: string }) => {
    mocks.chapterRequested = id;
    return { data: mocks.handoutChapter, isLoading: { value: false } };
  },
}));
vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: (enabled: () => boolean) => {
  mocks.soundEnabled = enabled;
  return { data: mocks.sounds };
} }));
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({
  usePlaylists: (enabled: () => boolean) => {
    mocks.playlistEnabled = enabled;
    return { data: mocks.playlists };
  },
  usePlaylistTracks: () => ({ data: mocks.tracks }),
}));
vi.mock("@/composables/soundboard/useSoundPlayback", () => ({
  useActionCheck: () => () => "play",
  useBlockedCheck: () => () => null,
}));
vi.mock("@/composables/soundboard/useAudioThemeTriggers", () => ({
  useActiveAudioTriggers: () => ({
    musicTrigger: { value: null },
    ambientTriggers: { value: [] },
    triggerForPlaylist: mocks.triggerForPlaylist,
    triggerForSound: () => null,
  }),
}));
vi.mock("@/lib/audio/audioTriggers", () => ({
  requestAudioCue: mocks.requestAudioCue,
  releaseAudioTheme: mocks.releaseAudioTheme,
}));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
function attachment(type: QuestBeatAttachmentType, overrides: Partial<QuestBeatAttachmentSummary> = {}): QuestBeatAttachmentSummary {
  return {
    id: "a1", beat_id: "b1", quest_id: "q1", campaign_id: "c1", attachment_type: type,
    ref_id: `${type}-1`, role: "", is_required: true, metadata: {}, sort_order: 0,
    created_by: "dm", created_at: "now", label: "Prepared material", target_exists: true,
    prep_gap: false, compact_detail: null, full_editor_to: "/full", ...overrides,
  };
}

describe("QuestRunContainedTool", () => {
  beforeEach(() => {
    mocks.npc.value = null;
    mocks.note.value = undefined;
    mocks.handout.value = undefined;
    mocks.handoutChapters.value = [{ id: "ch-1" }];
    mocks.handoutChapter.value = undefined;
    mocks.playlists.value = [];
    mocks.tracks.value = [];
    mocks.requestAudioCue.mockReset();
    mocks.releaseAudioTheme.mockReset();
    mocks.triggerForPlaylist.mockReset();
    mocks.triggerForPlaylist.mockImplementation(() => null);
    mocks.promptRoll.mockReset();
  });

  const global = { stubs: { Teleport: true, EntityLightbox: { template: "<div><slot /></div>" } } };

  it("opens the authoritative encounter runner with an exact Run return path", () => {
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("encounter", { ref_id: "encounter-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    const run = wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Open full-screen");
    expect(run?.props("to")).toBe("/encounters/encounter-1/run?returnTo=%2Fquests%2Fq1%3Fview%3Drun%26beat%3Db1");
  });

  it("replaces the encounter summary while the authoritative runner is focused", async () => {
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("encounter", { ref_id: "encounter-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });

    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Run here")!.trigger("click");
    expect(wrapper.findComponent({ name: "EncounterRunSurface" }).exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Focused encounter state stays in the existing Encounter Runner.");

    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Encounter summary")!.trigger("click");
    expect(wrapper.findComponent({ name: "EncounterRunSurface" }).exists()).toBe(false);
    expect(wrapper.text()).toContain("Focused encounter state stays in the existing Encounter Runner.");
  });

  it("fires an attached sound as a beat cue on the trigger bus (#870)", async () => {
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("sound", { id: "a1", beat_id: "b1", ref_id: "sound-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Play cue")!.trigger("click");
    expect(mocks.requestAudioCue).toHaveBeenCalledWith({
      sourceId: "beat:b1:a1",
      kind: "beat",
      label: "Beat · The ambush",
      slot: "ambient",
      target: { soundId: "sound-1" },
    });
  });

  it.each([
    ["audio_scene", "ambient", "Ambient scene · 1 track", "Play scene"],
    ["playlist", "music", "Music playlist · 1 track", "Play playlist"],
  ] as const)("requests an attached %s as a beat cue through the trigger bus", async (type, playlistType, copy, action) => {
    mocks.playlists.value = [{ id: `${type}-1`, name: "Prepared audio", playlist_type: playlistType }];
    mocks.tracks.value = [{ id: "track-1" }];
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment(type, { id: "a1", beat_id: "b1", ref_id: `${type}-1` }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });

    expect(wrapper.text()).toContain(copy);
    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === action)!.trigger("click");
    expect(mocks.requestAudioCue).toHaveBeenCalledWith({
      sourceId: "beat:b1:a1",
      kind: "beat",
      label: "Beat · The ambush",
      slot: playlistType,
      target: { playlistId: `${type}-1` },
    });
  });

  it("releases the cue instead of requesting it again once this beat's cue owns the slot", async () => {
    mocks.playlists.value = [{ id: "playlist-1", name: "Prepared audio", playlist_type: "music" }];
    mocks.tracks.value = [{ id: "track-1" }];
    mocks.triggerForPlaylist.mockImplementation((id) => (id === "playlist-1" ? { sourceId: "beat:b1:a1" } : null));
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("playlist", { id: "a1", beat_id: "b1", ref_id: "playlist-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });

    const button = wrapper.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === "Stop playlist")!;
    await button.trigger("click");

    expect(mocks.releaseAudioTheme).toHaveBeenCalledWith("beat:b1:a1");
    expect(mocks.requestAudioCue).not.toHaveBeenCalled();
  });

  it("does not read this playlist as active when a different source owns it", () => {
    mocks.playlists.value = [{ id: "playlist-1", name: "Prepared audio", playlist_type: "music" }];
    mocks.tracks.value = [{ id: "track-1" }];
    // A location's ambience happens to be playing the same playlist — this
    // beat's own cue button must not read that as itself being active.
    mocks.triggerForPlaylist.mockImplementation((id) => (id === "playlist-1" ? { sourceId: "location:1" } : null));
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("playlist", { id: "a1", beat_id: "b1", ref_id: "playlist-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });

    expect(wrapper.findAllComponents({ name: "AppButton" }).some((b) => b.props("label") === "Play playlist")).toBe(true);
  });

  it("gives the slot back when the cockpit is left", () => {
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("sound", { id: "a1", beat_id: "b1", ref_id: "sound-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    wrapper.unmount();
    expect(mocks.releaseAudioTheme).toHaveBeenCalledWith("beat:b1:a1");
  });

  it("shows an entity quick view and closes back to the beat", async () => {
    mocks.npc.value = { name: "Mira", occupation: "Guide", status: "alive", personality: "Never wastes a word." };
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("npc", { ref_id: "npc-1", label: "Mira" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    expect(wrapper.text()).toContain("Guide · alive");
    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Back to beat")!.trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("renders an attached note body and gates unrelated queries", () => {
    mocks.note.value = { title: "Bell lore", tags: ["bell"], content: "note-body" };
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("note", { ref_id: "note-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    expect(wrapper.findComponent({ name: "RichTextViewer" }).props("content")).toBe("note-body");
    expect(wrapper.text()).toContain("bell");
    expect(mocks.noteId.value).toBe("note-1");
    expect(mocks.handoutId.value).toBe("");
    expect(mocks.monsterId.value).toBe("");
    expect(mocks.soundEnabled?.()).toBe(false);
    expect(mocks.playlistEnabled?.()).toBe(false);
  });

  it("rolls a check through the shared dice roller and posts as the DM", async () => {
    mocks.promptRoll.mockResolvedValue({ total: 14, label: "Insight check", breakdown: [], modifier: 0, isCrit: false, isFumble: false });
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: {
        attachment: attachment("check", {
          ref_id: "check",
          label: "Insight DC 15",
          compact_detail: "Contested by Deception",
          metadata: { skill: "Insight", dc: 15, contested_by: "Deception" },
        }),
        returnTo: "/quests/q1?view=run&beat=b1",
        beatTitle: "The ambush",
      },
      global,
    });

    expect(wrapper.text()).toContain("Insight DC 15");
    expect(wrapper.text()).toContain("Contested by Deception");
    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Roll")!.trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 20: 1 }, modifier: 0, label: "Insight check", senderName: "DM" }));
    expect(wrapper.text()).toContain("Rolled 14");
  });

  it("marks a check outcome locally without touching the schema", async () => {
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: {
        attachment: attachment("check", { ref_id: "check", metadata: { skill: "Athletics", dc: 12 } }),
        returnTo: "/quests/q1?view=run&beat=b1",
        beatTitle: "The ambush",
      },
      global,
    });

    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Mark as passed")!.trigger("click");
    expect(wrapper.text()).toContain("Marked passed");
  });

  it("renders the first chapter of an attached Scriptorium handout, and says when a book has more", () => {
    mocks.handout.value = { title: "The prophecy", doc_type: "handout", word_count: 42, is_published: false, audience: "nobody", audience_members: [] };
    mocks.handoutChapter.value = { id: "ch-1", content: { type: "doc", content: [] } };
    mocks.handoutChapters.value = [{ id: "ch-1" }, { id: "ch-2" }];
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("handout", { ref_id: "handout-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    const view = wrapper.findComponent({ name: "ScriptoriumDocumentView" });
    expect(view.props("document")).toEqual(mocks.handout.value);
    expect(view.props("content")).toEqual({ type: "doc", content: [] });
    // Only the first chapter body is requested: an attached book must not load whole.
    expect(mocks.chapterRequested.value).toBe("ch-1");
    expect(wrapper.text()).toContain("Chapter 1 of 2");
    expect(wrapper.text()).toContain("handout · 42 words · draft");
    expect(mocks.handoutId.value).toBe("handout-1");
    expect(mocks.noteId.value).toBe("");
  });

  it("offers Give to players through the shared share control, starting on the whole party", () => {
    mocks.handout.value = { title: "The prophecy", doc_type: "handout", word_count: 42, is_published: false, audience: "nobody", audience_members: [] };
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("handout", { ref_id: "handout-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    const control = wrapper.findComponent({ name: "HandoutShareControl" });
    expect(control.props("handout")).toEqual(mocks.handout.value);
    expect(control.props("initialRecipients")).toEqual(["pm-1", "pm-2"]);
  });

  // Bug caught: the note read the old list, which a handout given to the whole party never fills.
  it("says players already have a handout given to the party, and says nothing for one given to no one", () => {
    const mountIt = () =>
      shallowMount(QuestRunContainedTool, {
        props: { attachment: attachment("handout", { ref_id: "handout-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
        global,
      });
    mocks.handout.value = { title: "The prophecy", doc_type: "handout", word_count: 42, is_published: false, audience: "party", audience_members: [] };
    expect(mountIt().text()).toContain("Players already have this.");
    mocks.handout.value = { title: "The prophecy", doc_type: "handout", word_count: 42, is_published: false, audience: "nobody", audience_members: [] };
    expect(mountIt().text()).not.toContain("Players already have this.");
  });

  it("a playlist with no tracks asks for no cue", async () => {
    mocks.playlists.value = [{ id: "playlist-1", name: "Empty", playlist_type: "music" }];
    mocks.tracks.value = [];
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("playlist", { ref_id: "playlist-1" }), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    await wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Play playlist")!.trigger("click");
    expect(mocks.requestAudioCue).not.toHaveBeenCalled();
  });

  it("Escape closes the contained tool", () => {
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("npc"), returnTo: "/quests/q1?view=run&beat=b1", beatTitle: "The ambush" },
      global,
    });
    const escape = hotkeys.calls.at(-1)!.find((entry) => entry.combo === "escape")!;
    escape.handler();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("only reads items when the attachment is an item", () => {
    shallowMount(QuestRunContainedTool, { props: { attachment: attachment("npc"), returnTo: "/x", beatTitle: "The ambush" }, global });
    expect(mocks.itemOptions?.().enabled).toBe(false);
    shallowMount(QuestRunContainedTool, { props: { attachment: attachment("item"), returnTo: "/x", beatTitle: "The ambush" }, global });
    expect(mocks.itemOptions?.().enabled).toBe(true);
  });

  it("the Roll button is free again once the roll has been made, or dismissed", async () => {
    mocks.promptRoll.mockResolvedValueOnce({ total: 9, label: "Insight check", breakdown: [], modifier: 0, isCrit: false, isFumble: false }).mockResolvedValueOnce(null);
    const wrapper = shallowMount(QuestRunContainedTool, {
      props: { attachment: attachment("check", { ref_id: "check", metadata: { skill: "Insight", dc: 15 } }), returnTo: "/x", beatTitle: "The ambush" },
      global,
    });
    const roll = () => wrapper.findAllComponents({ name: "AppButton" }).find((button) => button.props("label") === "Roll")!;
    await roll().trigger("click");
    await flushPromises();
    expect(roll().props("loading")).toBe(false);
    await roll().trigger("click");
    await flushPromises();
    expect(roll().props("loading")).toBe(false);
    expect(wrapper.text()).toContain("Rolled 9");
  });
});
