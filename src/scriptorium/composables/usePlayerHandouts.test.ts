import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const session = vi.hoisted(() => ({
  activeCampaignId: "c1" as string | null,
  linkedPartyMemberId: "pm1" as string | null,
  playingAsMemberId: null as string | null,
}));
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ get activeCampaignId() { return session.activeCampaignId; } }),
}));
vi.mock("@/aiTable/public/table", () => ({
  useTableUiStore: () => ({ get playingAsMemberId() { return session.playingAsMemberId; } }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ get linkedPartyMemberId() { return session.linkedPartyMemberId; } }),
}));

import { createApp, defineComponent, h, ref } from "vue";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { flushPromises } from "@vue/test-utils";
import { fetchHandout, fetchHandouts, usePlayerHandout, usePlayerHandouts } from "./usePlayerHandouts";

function mountWith<T>(setup: () => T): T {
  let out!: T;
  const app = createApp(defineComponent({ setup() { out = setup(); return () => h("div"); } }));
  app.use(VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
  app.mount(document.createElement("div"));
  return out;
}

beforeEach(() => {
  fake.reset();
  session.activeCampaignId = "c1";
  session.linkedPartyMemberId = "pm1";
  session.playingAsMemberId = null;
});

/** What get_player_handouts answers: the server picks the rows, the client never filters. */
const listed = [
  { id: "mine-new", title: "mine-new", doc_type: "handout", campaign_id: "c1", kind: "book", theme: "grimoire", updated_at: "2026-02-01", created_at: "2026-01-01" },
  { id: "mine-old", title: "mine-old", doc_type: "handout", campaign_id: "c1", kind: "book", theme: "grimoire", updated_at: "2026-01-01", created_at: "2026-01-01" },
];

describe("fetchHandouts", () => {
  it("asks get_player_handouts for this campaign, naming no character, and never reads the documents table", async () => {
    fake.onRpc("get_player_handouts", () => listed);
    const rows = await fetchHandouts("c1");
    expect(rows.map((r) => r.id)).toEqual(["mine-new", "mine-old"]);
    const rpcs = fake.calls.filter((c) => c.kind === "rpc");
    // Fails if a player's own member id is sent again: the server refuses any non-DM that names a character.
    expect(rpcs.map((c) => c.payload)).toEqual([{ p_campaign_id: "c1", p_play_as_member_id: null }]);
    // The row carries a placed picture's untreated original; a player's read of it was the leak.
    expect(fake.calls.some((c) => c.kind === "table" && c.target === "scriptorium_documents")).toBe(false);
  });

  it("throws the error rather than reporting an empty list", async () => {
    fake.failNext("get_player_handouts", { message: "boom" });
    await expect(fetchHandouts("c1")).rejects.toMatchObject({ message: "boom" });
  });

  it("names the character a DM plays at the table", async () => {
    fake.onRpc("get_player_handouts", () => listed);
    await fetchHandouts("c1", "pm9");
    const rpcs = fake.calls.filter((c) => c.kind === "rpc");
    expect(rpcs.map((c) => c.payload)).toEqual([{ p_campaign_id: "c1", p_play_as_member_id: "pm9" }]);
  });
});

describe("fetchHandout", () => {
  const handout = { id: "mine-new", title: "T", chapters: [{ id: "c1", position: 0, title: "One" }], chapter: { id: "c1", title: "One", content: { type: "doc" } } };

  it("reads through the get_player_handout RPC, never the chapters table, naming the chapter when asked", async () => {
    fake.onRpc("get_player_handout", () => handout);
    expect((await fetchHandout("mine-new", "c1"))?.chapter?.id).toBe("c1");
    await fetchHandout("mine-new", null);
    const rpcs = fake.calls.filter((c) => c.kind === "rpc");
    expect(rpcs[0].payload).toEqual({ p_document_id: "mine-new", p_chapter_id: "c1", p_play_as_member_id: null });
    expect(rpcs[1].payload).toEqual({ p_document_id: "mine-new", p_play_as_member_id: null });
    await fetchHandout("mine-new", null, "pm9");
    // A DM playing a character names it; fails if the one-handout read falls back to the DM's own reach.
    expect(fake.calls.filter((c) => c.kind === "rpc")[2].payload).toEqual({ p_document_id: "mine-new", p_play_as_member_id: "pm9" });
    expect(fake.calls.some((c) => c.kind === "table" && c.target === "scriptorium_chapters")).toBe(false);
  });

  it("keeps only the placed art a reader can draw, so a malformed or script-capable entry never reaches the page", async () => {
    fake.onRpc("get_player_handout", () => ({
      ...handout,
      chapter: {
        ...handout.chapter,
        art: [{ blockId: "b1", src: "https://x.test/a.webp" }, { blockId: "b2", src: "javascript:alert(1)" }, { src: "https://x.test/b.webp" }],
      },
    }));
    expect((await fetchHandout("mine-new", null))?.chapter?.art).toEqual([{ blockId: "b1", src: "https://x.test/a.webp" }]);
  });

  it("returns null when the server refuses a withdrawn handout", async () => {
    fake.failNext("get_player_handout", { message: "Not authorized", code: "42501" });
    expect(await fetchHandout("mine-new", null)).toBeNull();
  });

  it("throws any other failure instead of reporting the handout withdrawn", async () => {
    fake.failNext("get_player_handout", { message: "nope", code: "XX000" });
    await expect(fetchHandout("mine-new", null)).rejects.toMatchObject({ message: "nope" });
  });
});

describe("the player's handout hooks", () => {
  it("read for a seated character, and read nothing for a DM without a seat", async () => {
    fake.onRpc("get_player_handout", (args) => ({ id: args.p_document_id, chapters: [], chapter: null }));
    fake.onRpc("get_player_handouts", () => listed);
    const seated = mountWith(() => ({ list: usePlayerHandouts(), one: usePlayerHandout("mine-new") }));
    await flushPromises();
    expect(seated.list.data.value?.map((d) => d.id)).toEqual(["mine-new", "mine-old"]);
    expect(seated.one.data.value?.id).toBe("mine-new");

    fake.calls.length = 0;
    session.linkedPartyMemberId = null;
    const dm = mountWith(() => ({ list: usePlayerHandouts(), one: usePlayerHandout("mine-new") }));
    await flushPromises();
    expect(fake.calls).toEqual([]);
    expect(dm.list.error.value).toBeNull();
    expect(dm.one.error.value).toBeNull();
  });

  it("sends no character for a player and the played character for a DM at the table", async () => {
    fake.onRpc("get_player_handouts", () => listed);
    mountWith(() => usePlayerHandouts());
    await flushPromises();
    session.playingAsMemberId = "pm9";
    mountWith(() => usePlayerHandouts());
    await flushPromises();
    const sent = fake.calls.filter((c) => c.kind === "rpc").map((c) => c.payload);
    expect(sent).toEqual([
      { p_campaign_id: "c1", p_play_as_member_id: null },
      { p_campaign_id: "c1", p_play_as_member_id: "pm9" },
    ]);
  });

  it("keeps each chapter of a handout in its own cache entry under the live-sync root", async () => {
    fake.onRpc("get_player_handout", (args) => ({ id: "mine-new", chapters: [], chapter: { id: args.p_chapter_id ?? "first" } }));
    const chapter = ref<string | null>(null);
    const one = mountWith(() => usePlayerHandout("mine-new", chapter));
    await flushPromises();
    expect(one.data.value?.chapter?.id).toBe("first");
    chapter.value = "c2";
    await flushPromises();
    expect(one.data.value?.chapter?.id).toBe("c2");
  });
});
