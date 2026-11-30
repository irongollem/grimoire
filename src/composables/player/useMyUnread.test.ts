import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { flushPromises } from "@vue/test-utils";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import { useMyUnread, unreadIdsOf } from "./useMyUnread";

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

const newQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const rpcCalls = () => fake.calls.filter((c) => c.target === "get_my_unread").map((c) => c.payload);

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
});

// Playing a character is kept for the tab in session storage; a test must not hand it to the next one.
afterEach(() => safeSessionStorage().clear());

describe("useMyUnread", () => {
  // Fails if the read is scoped to the wrong campaign, or returns something other than the RPC's rows.
  it("asks for the active campaign and returns the rows", async () => {
    useCampaignStore().activeCampaignId = "c1";
    const rows = [{ kind: "handout", entity_id: "h1", revealed_at: "2026-11-01T00:00:00Z", read_at: null, title: "Map" }];
    fake.onRpc("get_my_unread", () => rows);
    const q = mountWith(newQc(), () => useMyUnread());
    await flushPromises();
    expect(q.data.value).toEqual(rows);
    expect(rpcCalls()).toEqual([{ p_campaign_id: "c1", p_preview_member_id: null }]);
  });

  // Fails if a DM playing a member reads their own (empty) set: the played character's dots would never show.
  it("passes the played character's id when playing a character", async () => {
    useCampaignStore().activeCampaignId = "c1";
    useTableUiStore().enterTablePlay("m7");
    fake.onRpc("get_my_unread", () => []);
    mountWith(newQc(), () => useMyUnread());
    await flushPromises();
    expect(rpcCalls()).toEqual([{ p_campaign_id: "c1", p_preview_member_id: "m7" }]);
  });

  // Fails if an error is swallowed into "nothing unread" (a dot that silently never lights).
  it("throws the error", async () => {
    useCampaignStore().activeCampaignId = "c1";
    fake.failNext("get_my_unread", { message: "boom" });
    const q = mountWith(newQc(), () => useMyUnread());
    await flushPromises();
    expect(q.isError.value).toBe(true);
  });

  // Fails if the read fires with no campaign (an RPC with a null id).
  it("is disabled without a campaign", async () => {
    useCampaignStore().activeCampaignId = null;
    const q = mountWith(newQc(), () => useMyUnread());
    await flushPromises();
    expect(q.fetchStatus.value).toBe("idle");
    expect(fake.calls).toEqual([]);
  });
});

describe("unreadIdsOf", () => {
  // Fails if a person and a handout sharing an id are mixed, or the kind filter is dropped.
  it("holds only the asked kind", () => {
    const row = (kind: "npc" | "handout", id: string) => ({ kind, entity_id: id, revealed_at: "2026-11-01T00:00:00Z", read_at: null, title: null });
    expect([...unreadIdsOf([row("npc", "a"), row("handout", "b")], "handout")]).toEqual(["b"]);
    expect(unreadIdsOf(undefined, "npc").size).toBe(0);
  });
});
