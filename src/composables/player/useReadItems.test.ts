import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h } from "vue";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const session = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => session.user }));

import { useCampaignStore } from "@/stores/campaign";
import { useReadItems, useMarkRead, useReadOnLeave } from "./useReadItems";
import { MY_UNREAD_KEY } from "./useMyUnread";

function mountWith<T>(qc: QueryClient, setup: () => T): T {
  let out!: T;
  const app = createApp(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
  );
  app.use(VueQueryPlugin, { queryClient: qc });
  app.mount(document.createElement("div"));
  return out;
}

const marker = (entity_type: string, entity_id: string, over: Record<string, unknown> = {}) => ({
  user_id: "u1",
  campaign_id: "c1",
  entity_type,
  entity_id,
  read_at: "2026-10-01T00:00:00Z",
  ...over,
});

beforeEach(() => {
  fake.reset();
  session.user = { id: "u1" };
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
});

describe("useReadItems", () => {
  it("reads only my markers in this campaign for the asked type, never another member's, another campaign's or another type's", async () => {
    fake.seed("player_read_items", [
      marker("quest", "q1"),
      marker("quest", "q-theirs", { user_id: "u2" }),
      marker("quest", "q-elsewhere", { campaign_id: "c2" }),
      marker("monster", "m1"),
    ]);
    const r = mountWith(new QueryClient(), () => useReadItems("quest"));
    await vi.waitFor(() => expect(r.readAt.value).toBeDefined());
    // Keyed by the bare id: the People page looked a bare id up in a `type:id` map once and kept every revealed person face down.
    expect([...(r.readAt.value?.keys() ?? [])]).toEqual(["q1"]);
    expect(r.isNew("q1")).toBe(false);
    const other = mountWith(new QueryClient(), () => useReadItems("puzzle"));
    await vi.waitFor(() => expect(other.readAt.value).toBeDefined());
    expect(other.isNew("q1")).toBe(true);
  });

  it("a failed read is an error, not 'nothing is read'", async () => {
    fake.failNext("player_read_items", { message: "network" });
    const r = mountWith(new QueryClient({ defaultOptions: { queries: { retry: false } } }), () => useReadItems("quest"));
    await vi.waitFor(() => expect(r.isError.value).toBe(true));
  });

  // Bug: an edit lit a thing again after it was read (#1318).
  it("a thing is new until it is opened, and an unread set that has not loaded lights nothing", async () => {
    fake.seed("player_read_items", [marker("quest", "q1", { read_at: "2020-01-01T00:00:00Z" })]);
    const r = mountWith(new QueryClient(), () => useReadItems("quest"));
    expect(r.isNew("q2")).toBe(false);
    await vi.waitFor(() => expect(r.readAt.value).toBeDefined());
    expect(r.isNew("q1")).toBe(false);
    expect(r.isNew("q2")).toBe(true);
  });
});

describe("useMarkRead", () => {
  function setup() {
    return mountWith(new QueryClient({ defaultOptions: { queries: { retry: false } } }), () => ({
      markers: useReadItems("quest"),
      puzzles: useReadItems("puzzle"),
      mark: useMarkRead(),
    }));
  }

  it("marks an item read for me in this campaign, in the shared entry at once, for its own type only", async () => {
    const { markers, puzzles, mark } = setup();
    await vi.waitFor(() => expect(markers.readAt.value).toBeDefined());
    expect(markers.isNew("q9")).toBe(true);
    mark.mutate({ entityType: "quest", entityId: "q9" });
    await vi.waitFor(() => expect(markers.isNew("q9")).toBe(false));
    expect(puzzles.isNew("q9")).toBe(true);
    await vi.waitFor(() => expect(fake.rows("player_read_items")).toHaveLength(1));
    expect(fake.rows("player_read_items")[0]).toMatchObject({ user_id: "u1", campaign_id: "c1", entity_type: "quest", entity_id: "q9" });
  });

  // Fails if the client sends its own clock again: a phone running behind would leave a thing unread for good, because the
  // server compares this time with the reveal it timed itself (a trigger stamps read_at).
  it("marking again upserts the one marker and sends no read_at of its own", async () => {
    fake.seed("player_read_items", [marker("quest", "q9")]);
    const { markers, mark } = setup();
    await vi.waitFor(() => expect(markers.readAt.value).toBeDefined());
    mark.mutate({ entityType: "quest", entityId: "q9" });
    await vi.waitFor(() => expect(mark.isSuccess.value).toBe(true));
    expect(fake.rows("player_read_items")).toHaveLength(1);
    const write = fake.calls.find((c) => c.target === "player_read_items" && c.op !== "select");
    expect(write?.payload).not.toHaveProperty("read_at");
  });

  // Fails if marking a person, place or handout read leaves it in the unread set until the next ring: the nav dot would
  // stay lit after the player opened the thing.
  it("takes a person, place or handout out of the unread set at once, and leaves the others", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const row = (kind: string, id: string) => ({ kind, entity_id: id, revealed_at: "2026-11-01T00:00:00Z", read_at: null, title: null });
    qc.setQueryData([...MY_UNREAD_KEY, "c1", null], [row("handout", "h1"), row("handout", "h2"), row("npc", "h1")]);
    const { mark } = mountWith(qc, () => ({ mark: useMarkRead() }));
    mark.mutate({ entityType: "handout", entityId: "h1" });
    await vi.waitFor(() => expect(mark.isSuccess.value).toBe(true));
    expect(qc.getQueryData<{ kind: string; entity_id: string }[]>([...MY_UNREAD_KEY, "c1", null])?.map((r) => `${r.kind}:${r.entity_id}`)).toEqual(["handout:h2", "npc:h1"]);
  });

  // Fails if marking a note, puzzle, quest or notice board read leaves it in the unread set: the dot would stay lit after the player opened it.
  it("takes a note, puzzle, quest, notice board or canon kind out of the unread set at once", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const row = (kind: string, id: string) => ({ kind, entity_id: id, revealed_at: "2026-11-01T00:00:00Z", read_at: null, title: null });
    const key = [...MY_UNREAD_KEY, "c1", null];
    qc.setQueryData(key, [row("note", "x"), row("puzzle", "x"), row("quest", "x"), row("notice_board", "x"), row("canon_told", "x"), row("canon_lore", "x"), row("canon_backstory", "x")]);
    const { mark } = mountWith(qc, () => ({ mark: useMarkRead() }));
    for (const entityType of ["note", "puzzle", "quest", "notice_board", "canon_told", "canon_lore", "canon_backstory"]) {
      mark.mutate({ entityType, entityId: "x" });
      await vi.waitFor(() => expect(mark.isSuccess.value).toBe(true));
    }
    expect(qc.getQueryData<unknown[]>(key)).toEqual([]);
  });

  it("marking another item keeps both markers, and leaves a cached entry for other types alone", async () => {
    const qc = new QueryClient();
    const { markers, mark, monsters } = mountWith(qc, () => ({
      markers: useReadItems("quest"),
      monsters: useReadItems("monster"),
      mark: useMarkRead(),
    }));
    await vi.waitFor(() => expect(markers.readAt.value && monsters.readAt.value).toBeDefined());
    mark.mutate({ entityType: "quest", entityId: "q1" });
    await vi.waitFor(() => expect(mark.isSuccess.value).toBe(true));
    mark.mutate({ entityType: "quest", entityId: "q2" });
    await vi.waitFor(() => expect(fake.rows("player_read_items")).toHaveLength(2));
    expect([...(monsters.readAt.value?.keys() ?? [])]).toEqual([]);
  });

  it("writes nothing when no campaign is active", async () => {
    const { markers, mark } = setup();
    await vi.waitFor(() => expect(markers.readAt.value).toBeDefined());
    useCampaignStore().activeCampaignId = null;
    mark.mutate({ entityType: "quest", entityId: "q9" });
    await vi.waitFor(() => expect(mark.isSuccess.value).toBe(true));
    expect(fake.rows("player_read_items")).toEqual([]);
  });

  it("puts the item back to unread when the write fails", async () => {
    const { markers, mark } = setup();
    await vi.waitFor(() => expect(markers.readAt.value).toBeDefined());
    fake.failNext("player_read_items", { message: "network" });
    mark.mutate({ entityType: "quest", entityId: "q9" });
    await vi.waitFor(() => expect(mark.isError.value).toBe(true));
    expect(markers.isNew("q9")).toBe(true);
  });

  it("writes nothing when nobody is signed in", async () => {
    const { markers, mark } = setup();
    await vi.waitFor(() => expect(markers.readAt.value).toBeDefined());
    session.user = null;
    mark.mutate({ entityType: "quest", entityId: "q9" });
    await vi.waitFor(() => expect(mark.isSuccess.value).toBe(true));
    expect(fake.rows("player_read_items")).toEqual([]);
  });
});

describe("useReadOnLeave", () => {
  // Bug: downtime outcomes asked "is it new" in a way that always said no, so none was ever marked and the dot stayed for good.
  it("marks what was new when the page is left, not before, and leaves a read one's marker alone", async () => {
    fake.seed("player_read_items", [marker("downtime_outcome", "old")]);
    let out!: ReturnType<typeof useReadItems>;
    const app = createApp(defineComponent({
      setup() {
        out = useReadItems("downtime_outcome");
        useReadOnLeave("downtime_outcome", () => ["old", "fresh"], out.isNew);
        return () => h("div");
      },
    }));
    app.use(VueQueryPlugin, { queryClient: new QueryClient() });
    app.mount(document.createElement("div"));
    await vi.waitFor(() => expect(out.readAt.value).toBeDefined());
    const ids = () => fake.rows("player_read_items").map((r) => r.entity_id).sort();
    expect(ids()).toEqual(["old"]);
    const from = vi.spyOn(fake.client, "from");
    app.unmount();
    await vi.waitFor(() => expect(ids()).toEqual(["fresh", "old"]));
    expect(from).toHaveBeenCalledTimes(1);
    from.mockRestore();
  });
});
