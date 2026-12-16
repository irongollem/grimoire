// Which rows may be indexed by meaning (#1449). An embedding sends a record's text to a provider, so it follows the
// record's campaign: No AI means nothing of that campaign is embedded. A record that belongs to no campaign (a DM's own
// homebrew, shared across theirs) is held back only when every campaign its author owns is No AI: then the author has
// said no AI everywhere they could. Shared library content has no author and no campaign and is not gated.

import type { SupabaseClient } from "@supabase/supabase-js";
import { allowsCall, type GatedCallName } from "./aiCalls.ts";

export interface GatedRow {
  campaign_id?: string | null;
  user_id?: string | null;
}

/** A predicate over `rows`: may this one be embedded? Reads the campaigns concerned, and throws if it cannot. */
export async function embeddable(
  admin: SupabaseClient,
  call: GatedCallName,
  rows: readonly GatedRow[],
): Promise<(row: GatedRow) => boolean> {
  const campaignIds = [...new Set(rows.flatMap((r) => (r.campaign_id ? [r.campaign_id] : [])))];
  const authors = [...new Set(rows.flatMap((r) => (!r.campaign_id && r.user_id ? [r.user_id] : [])))];

  // Chunked: a backfill asks about a whole table's campaigns at once, and the ids travel in the URL.
  const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, (i + 1) * 200));

  const levels = new Map<string, unknown>();
  const owned = new Map<string, unknown[]>();
  for (const ids of chunks(campaignIds)) {
    const { data, error } = await admin.from("campaigns").select("id, ai_level").in("id", ids);
    if (error) throw new Error(`Failed to read campaigns: ${error.message}`);
    for (const c of (data ?? []) as { id: string; ai_level: unknown }[]) levels.set(c.id, c.ai_level);
  }
  for (const ids of chunks(authors)) {
    const { data, error } = await admin.from("campaigns").select("user_id, ai_level").in("user_id", ids);
    if (error) throw new Error(`Failed to read campaigns: ${error.message}`);
    for (const c of (data ?? []) as { user_id: string; ai_level: unknown }[]) {
      owned.set(c.user_id, [...(owned.get(c.user_id) ?? []), c.ai_level]);
    }
  }

  return (row) => {
    // A campaign that is not there allows nothing.
    if (row.campaign_id) return levels.has(row.campaign_id) && allowsCall(levels.get(row.campaign_id), call);
    const mine = row.user_id ? owned.get(row.user_id) : undefined;
    return mine === undefined || mine.some((level) => allowsCall(level, call));
  };
}
