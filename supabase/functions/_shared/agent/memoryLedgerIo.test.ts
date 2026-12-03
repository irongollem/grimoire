import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { FOLD_AT, FOLD_BATCH, SUMMARY_KIND } from "../memoryLayers";
import { fitSummary, SUMMARY_MAX_CHARS } from "./memoryFold";
import { foldIfDue, loadLedger, memberLedger, npcLedger } from "./memoryLedgerIo";
import type { CallModel, ModelStep } from "./types";

const minute = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString();
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: `m${n}`, npc_id: "honey", campaign_id: "c1", kind: "event", body: `memory ${n}`, created_at: minute(n), keystone: false, covers_until: null, session_id: null, party_member_ids: [], ...over,
});
const usage = { provider: "openai", model: "gpt-6-luna", inputTokens: 700, outputTokens: 130, cacheReadTokens: 0, cacheWriteTokens: 0 };
const answering = (text: string, seen: string[] = []): CallModel => async (request) => {
  seen.push(request.messages.map((m) => m.blocks.map((b) => ("text" in b ? b.text : "")).join("")).join(""));
  return { blocks: [{ type: "text", text }], stop: "end", usage } as ModelStep;
};
const fold = (client: SupabaseClient, callModel: CallModel, owner = npcLedger("honey")) =>
  foldIfDue({ client, owner, campaignId: "c1", userId: "dm", name: "Honeycomb", lineOf: (r) => `- ${r.body}`, callModel, provenance: { provider: "openai", model: "gpt-6-luna" } });

describe("loadLedger", () => {
  // Bug: another character's memories, or another campaign's, carried into this one's call.
  it("reads only this character's ledger in this campaign", async () => {
    const fake = createSupabaseFake();
    fake.seed("npc_memories", [row(1), row(2, { npc_id: "crumb" }), row(3, { campaign_id: "c2" }), row(4, { keystone: true })]);
    const layers = await loadLedger(fake.client as unknown as SupabaseClient, npcLedger("honey"), "c1");
    expect([...layers.keystones, ...layers.recent].map((r) => r.id)).toEqual(["m4", "m1"]);
  });
});

describe("foldIfDue", () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => row(i + 1));

  it("folds nothing and calls no model while the newer memories fit", async () => {
    const fake = createSupabaseFake();
    fake.seed("npc_memories", many(FOLD_AT));
    const seen: string[] = [];
    expect(await fold(fake.client as unknown as SupabaseClient, answering("x", seen))).toBeNull();
    expect(seen).toEqual([]);
  });

  // Bug: the first fold wrote no mark, so the same memories were folded again on every turn.
  it("writes the first summary with its mark at the last memory folded", async () => {
    const fake = createSupabaseFake();
    fake.seed("npc_memories", many(FOLD_AT + 1));
    const client = fake.client as unknown as SupabaseClient;
    expect(await fold(client, answering("I remember the glass case."))).toEqual(usage);
    const { data } = await client.from("npc_memories").select("*").eq("kind", SUMMARY_KIND);
    expect(data).toEqual([expect.objectContaining({ npc_id: "honey", body: "I remember the glass case.", covers_until: minute(FOLD_BATCH), keystone: false })]);
    const layers = await loadLedger(client, npcLedger("honey"), "c1");
    expect(layers.recent).toHaveLength(FOLD_AT + 1 - FOLD_BATCH);
  });

  // Bug: a fold that forgot what the summary already held, so each fold kept only the newest dozen.
  it("folds into the summary there is, giving the model what it remembered before", async () => {
    const fake = createSupabaseFake();
    const before = { ...row(0, { kind: SUMMARY_KIND, body: "Chicory blamed me for the glass case.", covers_until: minute(0) }), id: "sum" };
    fake.seed("npc_memories", [before, ...many(FOLD_AT + 1)]);
    const client = fake.client as unknown as SupabaseClient;
    const seen: string[] = [];
    await fold(client, answering("Still the glass case, and kindness since.", seen));
    expect(seen[0]).toContain("Chicory blamed me for the glass case.");
    const { data } = await client.from("npc_memories").select("*").eq("id", "sum").single();
    expect(data).toMatchObject({ body: "Still the glass case, and kindness since.", covers_until: minute(FOLD_BATCH) });
  });

  // Bug: the read for a fold took the oldest memories of the whole ledger, so behind a long folded past it saw only
  // memories already folded and no fold was ever due again.
  it("reads past a long folded past to the memories still to fold", async () => {
    const fake = createSupabaseFake();
    const before = { ...row(0, { kind: SUMMARY_KIND, body: "old", covers_until: minute(60) }), id: "sum" };
    fake.seed("npc_memories", [before, ...Array.from({ length: 60 + FOLD_AT + 1 }, (_, i) => row(i + 1))]);
    const client = fake.client as unknown as SupabaseClient;
    expect(await fold(client, answering("new"))).toEqual(usage);
    const { data } = await client.from("npc_memories").select("*").eq("id", "sum").single();
    expect(data).toMatchObject({ covers_until: minute(60 + FOLD_BATCH) });
  });

  // Bug: two folds at once, the slower one moving the mark back over memories the faster one folded.
  it("leaves a summary another fold moved meanwhile", async () => {
    const fake = createSupabaseFake();
    const before = { ...row(0, { kind: SUMMARY_KIND, body: "old", covers_until: minute(0) }), id: "sum" };
    fake.seed("npc_memories", [before, ...many(FOLD_AT + 1)]);
    const client = fake.client as unknown as SupabaseClient;
    const racing: CallModel = async (request) => {
      await client.from("npc_memories").update({ body: "moved", covers_until: minute(5) }).eq("id", "sum");
      return answering("mine")(request);
    };
    expect(await fold(client, racing)).toEqual(usage);
    const { data } = await client.from("npc_memories").select("*").eq("id", "sum").single();
    expect(data).toMatchObject({ body: "moved", covers_until: minute(5) });
  });

  it("writes a party member's summary to their own ledger", async () => {
    const fake = createSupabaseFake();
    fake.seed("party_member_memories", Array.from({ length: FOLD_AT + 1 }, (_, i) => ({ ...row(i + 1), npc_id: undefined, party_member_id: "folio" })));
    const client = fake.client as unknown as SupabaseClient;
    await fold(client, answering("Folio's account."), memberLedger("folio"));
    const { data } = await client.from("party_member_memories").select("*").eq("kind", SUMMARY_KIND);
    expect(data).toEqual([expect.objectContaining({ party_member_id: "folio", user_id: "dm" })]);
  });
});

describe("memoryFold", () => {
  it("keeps a long answer whole up to its last sentence that fits the column", () => {
    const text = `${"A sentence. ".repeat(200)}`;
    const fitted = fitSummary(text);
    expect(fitted.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    expect(fitted.endsWith(".")).toBe(true);
  });

});
