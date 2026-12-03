import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { formatNpcPromptLayers, loadNpcPromptLayers, NO_LAYERS, npcFoldLine } from "./npcPromptLayers";

const fake = createSupabaseFake();
const client = fake.client as unknown as SupabaseClient;

const memoryRow = (over: Record<string, unknown>) => ({
  id: "mem", npc_id: "npc-1", campaign_id: "c1", kind: "revealed", body: "x", created_at: "2026-10-01T00:00:00Z",
  session_id: null, party_member_ids: [], keystone: false, covers_until: null, ...over,
});

beforeEach(() => fake.reset());

describe("loadNpcPromptLayers", () => {
  it("resolves session labels and the names of who was present", async () => {
    fake.seed("npc_memories", [
      memoryRow({ id: "a", body: "newer", created_at: "2026-10-02T00:00:00Z", session_id: "s2", party_member_ids: ["m1", "gone"] }),
      memoryRow({ id: "b", body: "older", session_id: "s1" }),
    ]);
    fake.seed("campaign_sessions", [
      { id: "s1", campaign_id: "c1", number: 3, title: "Mere" },
      { id: "s2", campaign_id: "c1", number: null, title: " Into the Dark " },
    ]);
    fake.seed("party_members", [{ id: "m1", campaign_id: "c1", name: "Wren" }]);
    const { recent } = await loadNpcPromptLayers(client, "npc-1", "c1");
    expect(recent.map((m) => [m.body, m.sessionLabel, m.present])).toEqual([["older", "Session 3", []], ["newer", "Into the Dark", ["Wren"]]]);
  });

  it("never resolves a session title or a character name from another campaign", async () => {
    fake.seed("npc_memories", [memoryRow({ session_id: "s-foreign", party_member_ids: ["m-foreign"] })]);
    fake.seed("campaign_sessions", [{ id: "s-foreign", campaign_id: "c2", number: 9, title: "Their secret plot" }]);
    fake.seed("party_members", [{ id: "m-foreign", campaign_id: "c2", name: "Other table's hero" }]);
    const [only] = (await loadNpcPromptLayers(client, "npc-1", "c1")).recent;
    expect([only.sessionLabel, only.present]).toEqual([null, []]);
  });

  it("labels the zeroth session as Session 0, not by its title", async () => {
    fake.seed("npc_memories", [memoryRow({ session_id: "s0" })]);
    fake.seed("campaign_sessions", [{ id: "s0", campaign_id: "c1", number: 0, title: "Character creation" }]);
    expect((await loadNpcPromptLayers(client, "npc-1", "c1")).recent[0].sessionLabel).toBe("Session 0");
  });

  it("logs and continues without memories when the read fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake.failNext("npc_memories", { message: "boom" });
    expect(await loadNpcPromptLayers(client, "npc-1", "c1")).toEqual(NO_LAYERS);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("formatNpcPromptLayers", () => {
  const line = (body: string, created_at: string) => ({ kind: "event" as const, body, created_at, sessionLabel: null, present: [] });

  // The disguise rule (#1019): the DM may edit the summary and write the true name into it.
  it("masks the true name in the summary too", () => {
    const out = formatNpcPromptLayers({ summary: "Bram admitted it all.", keystones: [], recent: [] }, { name: "Bram", disguise_name: "Old Tobin", is_revealed: false });
    expect(out).toContain("Old Tobin admitted it all.");
    expect(out).not.toContain("Bram");
  });

  // Bug: keystones listed apart from the rest read as newer than they are.
  it("reads the keystones and the recent memories as one list in time order", () => {
    const out = formatNpcPromptLayers({ summary: null, keystones: [line("old promise", "2026-10-01T00:00:00Z")], recent: [line("today", "2026-10-03T00:00:00Z"), line("yesterday", "2026-10-02T00:00:00Z")] }, { name: "X", disguise_name: null, is_revealed: false });
    expect(out.indexOf("old promise")).toBeLessThan(out.indexOf("yesterday"));
    expect(out.indexOf("yesterday")).toBeLessThan(out.indexOf("today"));
  });
});

describe("npcFoldLine", () => {
  // Bug: the fold's input carried a disguised NPC's true name to the model, which its own call never sees.
  it("never lets the true name of a disguised character reach the fold", () => {
    const line = npcFoldLine({ kind: "promise", body: "Bram Ashford promised the key." }, { name: "Bram Ashford", disguise_name: "Old Tom", is_revealed: false });
    expect(line).not.toContain("Bram");
    expect(line).toContain("Old Tom promised the key.");
  });
});
