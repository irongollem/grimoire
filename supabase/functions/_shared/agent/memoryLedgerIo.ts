// The database half of a character's memory layers (#1021): reading what its call carries, and folding the oldest
// memories into its summary when a fold is due. One code path for an NPC's ledger (`npc_memories`) and a party
// member's (`party_member_memories`). The rules are `memoryLayers.ts`, the call is `memoryFold.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { FOLD_AT, FOLD_BATCH, foldPlan, KEYSTONE_MAX, memoryLayers, RECENT_MAX, SUMMARY_KIND, type Layers, type LedgerRow } from "../memoryLayers.ts";
import { foldMemories } from "./memoryFold.ts";
import type { AgentUsage, CallModel } from "./types.ts";

/** Whose ledger: an NPC's or a party member's, by the column that names them. */
export type LedgerOwner =
  | { table: "npc_memories"; column: "npc_id"; id: string }
  | { table: "party_member_memories"; column: "party_member_id"; id: string };

export const npcLedger = (id: string): LedgerOwner => ({ table: "npc_memories", column: "npc_id", id });
export const memberLedger = (id: string): LedgerOwner => ({ table: "party_member_memories", column: "party_member_id", id });

export interface MemoryRow extends LedgerRow {
  id: string;
  session_id: string | null;
  /** On an NPC's ledger only: the party members a memory is about. */
  party_member_ids?: string[];
}

const COLUMNS = {
  npc_memories: "id, kind, body, created_at, keystone, covers_until, session_id, party_member_ids",
  party_member_memories: "id, kind, body, created_at, keystone, covers_until, session_id",
} as const;

function rowsOf(data: unknown): MemoryRow[] {
  if (!Array.isArray(data)) throw new Error("expected a list of memory rows");
  return data as MemoryRow[];
}

async function summaryOf(client: SupabaseClient, owner: LedgerOwner, campaignId: string): Promise<MemoryRow | null> {
  const { data, error } = await client.from(owner.table).select(COLUMNS[owner.table])
    .eq(owner.column, owner.id).eq("campaign_id", campaignId).eq("kind", SUMMARY_KIND).maybeSingle();
  if (error) throw error;
  return (data as MemoryRow | null) ?? null;
}

/** Memories newer than the summary that are not keystones: the newest `limit`, or the oldest when `oldestFirst`. */
async function unfoldedRows(client: SupabaseClient, owner: LedgerOwner, campaignId: string, summary: MemoryRow | null, limit: number, oldestFirst: boolean): Promise<MemoryRow[]> {
  let query = client.from(owner.table).select(COLUMNS[owner.table])
    .eq(owner.column, owner.id).eq("campaign_id", campaignId).eq("keystone", false).neq("kind", SUMMARY_KIND);
  if (summary?.covers_until) query = query.gt("created_at", summary.covers_until);
  const { data, error } = await query.order("created_at", { ascending: oldestFirst }).limit(limit);
  if (error) throw error;
  return rowsOf(data);
}

/** What a character's call carries: its summary, its keystones and what is newer. Throws on a failed read. */
export async function loadLedger(client: SupabaseClient, owner: LedgerOwner, campaignId: string): Promise<Layers<MemoryRow>> {
  const [summary, keystones] = await Promise.all([
    summaryOf(client, owner, campaignId),
    client.from(owner.table).select(COLUMNS[owner.table]).eq(owner.column, owner.id).eq("campaign_id", campaignId)
      // A summary is never a keystone (`npc_memories_summary_private`), so no kind filter is needed here.
      .eq("keystone", true).order("created_at", { ascending: false }).limit(KEYSTONE_MAX + 1),
  ]);
  if (keystones.error) throw keystones.error;
  const recent = await unfoldedRows(client, owner, campaignId, summary, RECENT_MAX, false);
  const layers = memoryLayers([...(summary ? [summary] : []), ...rowsOf(keystones.data), ...recent]);
  // Counted from one more than is sent, so "some" and not how many.
  if (layers.keystonesUnsent > 0) console.warn(`memory: a character has more than ${KEYSTONE_MAX} keystones; the oldest are not sent.`);
  return layers;
}

/**
 * Folds the oldest memories into the character's summary when a fold is due (`foldPlan`), and returns what the call
 * used for the caller to bill; null when none was due. A summary another fold moved meanwhile is left as it is (the
 * next fold takes up where it ends) and the call is still billed: its tokens were spent.
 */
export async function foldIfDue(input: {
  client: SupabaseClient;
  owner: LedgerOwner;
  campaignId: string;
  /** Who the summary row is written as (`party_member_memories.user_id` is required): the table's owner. */
  userId: string;
  /** The name the character is shown under (its disguise while unrevealed). */
  name: string;
  /** One memory as a line of the fold's input; for an NPC, with the true name masked. */
  lineOf(row: MemoryRow): string;
  callModel: CallModel;
  provenance: { provider: string; model: string };
}): Promise<AgentUsage | null> {
  const { client, owner, campaignId } = input;
  const summary = await summaryOf(client, owner, campaignId);
  // Enough to fold one batch and know it is due; a backlog from failed folds is worked off a batch at a time.
  const open = await unfoldedRows(client, owner, campaignId, summary, FOLD_AT + FOLD_BATCH + 1, true);
  const plan = foldPlan([...(summary ? [summary] : []), ...open]);
  if (plan === null) return null;
  const { summary: written, usage } = await foldMemories({
    callModel: input.callModel,
    name: input.name,
    previous: summary?.body ?? null,
    lines: plan.fold.map(input.lineOf),
  });
  if (written === null) return usage;
  const ai_provenance = { generatorType: "memory_fold", provider: input.provenance.provider, model: input.provenance.model, generatedAt: new Date().toISOString(), edited: false };
  if (summary !== null) {
    // Only over the summary this fold read: two folds at once must not both move it.
    const { data, error } = await client.from(owner.table)
      .update({ body: written, covers_until: plan.coversUntil, ai_provenance })
      .eq("id", summary.id).eq("campaign_id", campaignId).eq("covers_until", summary.covers_until as string).select("id");
    if (error) throw error;
    if ((data ?? []).length === 0) console.warn("memory: a summary moved while it was being folded; this fold was not kept.");
    return usage;
  }
  const { error } = await client.from(owner.table).insert({
    [owner.column]: owner.id,
    campaign_id: campaignId,
    user_id: input.userId,
    kind: SUMMARY_KIND,
    body: written,
    covers_until: plan.coversUntil,
    keystone: false,
    ai_provenance,
  });
  // The one-summary index: another fold wrote the first summary meanwhile.
  if (error && error.code === "23505") {
    console.warn("memory: a first summary was written meanwhile; this fold was not kept.");
    return usage;
  }
  if (error) throw error;
  return usage;
}
