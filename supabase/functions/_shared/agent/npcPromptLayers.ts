// An NPC's memory layers as its call reads them (#1021): the summary, the keystones and the recent memories
// (`memoryLayers.ts`), each memory with its session label and the names of who was present. Shared by the table's
// character call and the Voice Coach. Edge only: `npcMemories.ts`, which formats the lines, is also the browser's.

import type { SupabaseClient } from "@supabase/supabase-js";
import { summaryBlock } from "../memoryLayers.ts";
import { formatNpcMemories, maskTrueName, NPC_MEMORY_PROMPT_LABELS, type NpcMemoryIdentity, type NpcMemoryKind, type PromptNpcMemory } from "../npcMemories.ts";
import { loadLedger, npcLedger, type MemoryRow } from "./memoryLedgerIo.ts";

export interface NpcPromptLayers {
  /** The character's own account of what it has folded in; null before the first fold. */
  summary: string | null;
  /** Never age out; oldest first. */
  keystones: PromptNpcMemory[];
  /** Newer than the summary and not keystones; oldest first. */
  recent: PromptNpcMemory[];
}

/** One of an NPC's memories as a line of its fold's input: labelled by kind, the true name withheld as from its call. */
export function npcFoldLine(row: { kind: string; body: string }, identity: NpcMemoryIdentity): string {
  return `- ${NPC_MEMORY_PROMPT_LABELS[row.kind as NpcMemoryKind]}: ${maskTrueName(row.body, identity)}`;
}

/** One of a party member's memories as a line of its fold's input. */
export const memberFoldLine = (row: { body: string }): string => `- ${row.body}`;

export const NO_LAYERS: NpcPromptLayers = { summary: null, keystones: [], recent: [] };

/** "Session 14", else the session's title, else nothing: sessionShortLabel's rule, which Deno cannot import. */
function promptSessionLabel(number: number | null, title: string | null): string | null {
  if (number !== null) return `Session ${number}`;
  return title?.trim() || null;
}

async function labelled(client: SupabaseClient, campaignId: string, rows: MemoryRow[]): Promise<PromptNpcMemory[]> {
  if (rows.length === 0) return [];
  const sessionIds = [...new Set(rows.flatMap((r) => (r.session_id ? [r.session_id] : [])))];
  const memberIds = [...new Set(rows.flatMap((r) => r.party_member_ids ?? []))];
  const [sessions, members] = await Promise.all([
    sessionIds.length
      ? client.from("campaign_sessions").select("id, number, title").in("id", sessionIds).eq("campaign_id", campaignId)
      : Promise.resolve({ data: [], error: null }),
    memberIds.length
      ? client.from("party_members").select("id, name").in("id", memberIds).eq("campaign_id", campaignId)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (sessions.error) throw sessions.error;
  if (members.error) throw members.error;
  const labels = new Map(
    (sessions.data as { id: string; number: number | null; title: string | null }[]).map((row) => [row.id, promptSessionLabel(row.number, row.title)] as const),
  );
  const names = new Map((members.data as { id: string; name: string }[]).map((m) => [m.id, m.name] as const));
  return rows.map((r) => ({
    kind: r.kind as NpcMemoryKind,
    body: r.body,
    created_at: r.created_at,
    sessionLabel: r.session_id ? (labels.get(r.session_id) ?? null) : null,
    present: (r.party_member_ids ?? []).flatMap((id) => {
      const name = names.get(id);
      return name ? [name] : [];
    }),
  }));
}

/**
 * An NPC's layers, read through `client` (the service role on the server) within the campaign. A failed read is
 * logged and answered with no memories: a character is felt live at the table, and speaks without them sooner than
 * not at all.
 */
export async function loadNpcPromptLayers(client: SupabaseClient, npcId: string, campaignId: string): Promise<NpcPromptLayers> {
  try {
    const layers = await loadLedger(client, npcLedger(npcId), campaignId);
    const [keystones, recent] = await Promise.all([labelled(client, campaignId, layers.keystones), labelled(client, campaignId, layers.recent)]);
    return { summary: layers.summary?.body ?? null, keystones, recent };
  } catch (e) {
    console.error("memory: an NPC's memories could not be read; the character speaks without them:", e);
    return NO_LAYERS;
  }
}

/**
 * The memory block of an NPC's call: its summary, then the memories (keystones and `recent`, oldest first). The
 * summary is masked like every memory: the DM may have edited the true name into it.
 */
export function formatNpcPromptLayers(layers: NpcPromptLayers, identity: NpcMemoryIdentity): string {
  const summary = summaryBlock(layers.summary === null ? null : { body: maskTrueName(layers.summary, identity) });
  const lines = [...layers.keystones, ...layers.recent].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  return [summary, formatNpcMemories(lines, identity)].filter((part) => part !== "").join("\n\n");
}
