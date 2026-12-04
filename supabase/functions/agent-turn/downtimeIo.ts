// What the narrator's downtime tool reads and writes (#1222, story 11). Every function takes the caller's own client:
// the narrator's writes run as the caller, who holds the DM membership, and `downtime_deck_backs` is DM-only by RLS.
//
// No credit is spent and no `downtime_draws` or `downtime_outcomes` row is written here. In the player portal a draw
// is a player's spend that the DM grants and resolves; at the AI table the AI Dungeon Master's own call replaces the
// DM's grant, so nothing is left to spend or to resolve. Only a prepped back is used up, as the DM's resolve does.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PreppedBack } from "../_shared/agent/downtime.ts";
import type { DowntimeDeckBack } from "../../../src/types/downtime.types.ts";
import { UUID_RE } from "../_shared/agent/parse.ts";

/** The optional rule is on unless the campaign switched it off: it is on by default, so no row means on. */
export async function downtimeEnabled(supabase: SupabaseClient, campaignId: string): Promise<boolean> {
  const { data, error } = await supabase.from("campaign_rules").select("enabled").eq("campaign_id", campaignId).eq("rule_key", "downtime").maybeSingle();
  if (error) throw error;
  return data === null || data.enabled !== false;
}

type Named = { id: string; name?: string; title?: string };

async function namesOf(supabase: SupabaseClient, campaignId: string, table: "npcs" | "items" | "notes", column: "name" | "title", ids: string[]): Promise<Map<string, string>> {
  // Ids that are not uuids are library ids (an item reward may be one): the uuid column would refuse them.
  const own = ids.filter((id) => UUID_RE.test(id));
  if (own.length === 0) return new Map();
  const { data, error } = await supabase.from(table).select(`id, ${column}`).eq("campaign_id", campaignId).in("id", own);
  if (error) throw error;
  return new Map((data as Named[] ?? []).flatMap((row): [string, string][] => { const name = row[column]; return name === undefined ? [] : [[row.id, name]]; }));
}

async function libraryItemNames(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const library = ids.filter((id) => !UUID_RE.test(id));
  if (library.length === 0) return new Map();
  const { data, error } = await supabase.from("library_items").select("id, name").in("id", library);
  if (error) throw error;
  return new Map((data ?? []).map((row): [string, string] => [row.id, row.name]));
}

/**
 * The campaign's backs not yet used up, with the name of what each rewards where it can be read. A name that cannot
 * be read stays null, and the narrator is told so, rather than made up.
 */
export async function loadPreppedBacks(supabase: SupabaseClient, campaignId: string): Promise<PreppedBack[]> {
  const { data, error } = await supabase.from("downtime_deck_backs").select("*").eq("campaign_id", campaignId).is("consumed_at", null);
  if (error) throw error;
  const backs = (data ?? []) as DowntimeDeckBack[];
  const idsOf = (type: string) => [...new Set(backs.filter((b) => b.reward_type === type).map((b) => b.reward_id))];
  const [npcs, items, library, notes] = await Promise.all([
    namesOf(supabase, campaignId, "npcs", "name", idsOf("npc")),
    namesOf(supabase, campaignId, "items", "name", idsOf("item")),
    libraryItemNames(supabase, idsOf("item")),
    namesOf(supabase, campaignId, "notes", "title", idsOf("note")),
  ]);
  const nameOf = (back: DowntimeDeckBack): string | null => {
    if (back.reward_type === "npc") return npcs.get(back.reward_id) ?? null;
    if (back.reward_type === "item") return items.get(back.reward_id) ?? library.get(back.reward_id) ?? null;
    if (back.reward_type === "note") return notes.get(back.reward_id) ?? null;
    return null;
  };
  return backs.map((back) => ({ back, rewardName: nameOf(back) }));
}

/**
 * Uses up a one-shot back, once the turn is kept. A recurring back is never used up, and a back already used up
 * meanwhile (the DM resolved a draw with it) is left as it is: both match no row, never an error.
 */
export async function consumeBack(supabase: SupabaseClient, campaignId: string, back: Pick<DowntimeDeckBack, "id" | "is_recurring">): Promise<void> {
  if (back.is_recurring) return;
  const { error } = await supabase.from("downtime_deck_backs").update({ consumed_at: new Date().toISOString() }).eq("campaign_id", campaignId).eq("id", back.id).is("consumed_at", null);
  if (error) throw error;
}
