// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h } from "vue";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm-1" }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: (e: Error) => e.message }) }));

import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import { useIsPresented, usePresent, usePresented, useStopPresenting, writePresentation } from "./usePresentation";

function mountWith<T>(setup: () => T): T {
  let out!: T;
  const app = createApp(defineComponent({ setup() { out = setup(); return () => h("div"); } }));
  app.use(VueQueryPlugin, { queryClient: new QueryClient() });
  app.mount(document.createElement("div"));
  return out;
}

const NONE = { presented_npc_id: null, presented_location_id: null, presented_document_id: null, presented_notice_board_id: null, presented_at: null };

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  fake.seed("campaigns", [{ id: "camp-1", ...NONE, presented_npc_id: "mira", presented_at: "2026-12-01T20:00:00Z" }]);
});

describe("writePresentation", () => {
  // Bug: presenting a place while a person was up wrote two columns, which the one-entry check refuses.
  it("presents one thing and clears whatever was presented before, with a fresh moment", async () => {
    const row = await writePresentation("camp-1", { kind: "location", id: "steps" });
    expect(row).toMatchObject({ presented_location_id: "steps", presented_npc_id: null, presented_document_id: null, presented_notice_board_id: null });
    expect(row.presented_at).not.toBe("2026-12-01T20:00:00Z");
  });

  // Bug: presenting the same person twice wrote identical values, so the server saw no change and the card never reopened.
  it("writes a moment even when the same thing is presented again", async () => {
    const before = fake.calls.length;
    await writePresentation("camp-1", { kind: "npc", id: "mira" });
    expect(JSON.stringify(fake.calls.slice(before))).toContain("presented_at");
  });

  it("stops by clearing every column, leaving the moment to the server", async () => {
    const row = await writePresentation("camp-1", null);
    expect(row).toMatchObject({ presented_npc_id: null, presented_location_id: null, presented_document_id: null, presented_notice_board_id: null });
  });
});

describe("what the campaign is presenting", () => {
  it("reads the active campaign row, and says whether this very thing is on the table", () => {
    useCampaignStore().activeCampaign = { id: "camp-1", ...NONE, presented_npc_id: "mira", presented_at: "t1" } as Campaign;
    const seen = mountWith(() => ({ now: usePresented(), mira: useIsPresented("npc", () => "mira"), orin: useIsPresented("npc", () => "orin"), place: useIsPresented("location", () => "mira") }));
    expect(seen.now.value).toEqual({ kind: "npc", id: "mira", at: "t1" });
    expect([seen.mira.value, seen.orin.value, seen.place.value]).toEqual([true, false, false]);
  });

  // Bug: the DM's own screen waited for the ring to catch up, so Stop looked like it did nothing.
  it("moves the store with the write, for the writer's own screen", async () => {
    const store = useCampaignStore();
    store.activeCampaignId = "camp-1";
    store.activeCampaign = { id: "camp-1", ...NONE, presented_npc_id: "mira", presented_at: "t1" } as Campaign;
    const writes = mountWith(() => ({ ...usePresent(), stopper: useStopPresenting() }));
    writes.stopper.stop();
    await vi.waitFor(() => expect(store.activeCampaign?.presented_npc_id).toBeNull());
    writes.present({ kind: "location", id: "steps" });
    await vi.waitFor(() => expect(store.activeCampaign?.presented_location_id).toBe("steps"));
  });
});
