// The tables named inside entries of the tables a journey may roll on (#1449): the campaign's own, and library
// ones from the sources the campaign has switched on. Read as the CALLER, so RLS still decides what they see.

import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_NESTING_DEPTH } from "../../../src/lib/rollTables/engine.ts";
import { tableRefsOf } from "../../../src/lib/rollTables/refs.ts";
import type { NamedTable } from "../_shared/agent/roadTables.ts";
import { UUID_RE } from "../_shared/agent/parse.ts";
import { namedTableFrom } from "./travelRows.ts";

type Row = Parameters<typeof namedTableFrom>[0];

/** Nothing is read unless a table names another; each round follows the names one table deeper. */
export async function loadNestedTables(client: SupabaseClient, campaignId: string, roots: readonly NamedTable[]): Promise<NamedTable[]> {
  const seen = new Set(roots.map((t) => t.id));
  const found: NamedTable[] = [];
  let sources: string[] | null = null;
  let last: readonly NamedTable[] = roots;

  for (let depth = 0; depth < MAX_NESTING_DEPTH; depth++) {
    const wanted = [...new Set(last.flatMap((t) => t.entries.flatMap((e) => tableRefsOf(e.label))))].filter((id) => !seen.has(id));
    if (wanted.length === 0) break;
    for (const id of wanted) seen.add(id);

    const own = wanted.filter((id) => UUID_RE.test(id));
    const library = wanted.filter((id) => !UUID_RE.test(id));
    const rows: Row[] = [];
    if (own.length > 0) {
      const { data, error } = await client
        .from("roll_tables")
        .select("id, name, dice, entries")
        .in("id", own)
        .or(`campaign_id.eq.${campaignId},campaign_id.is.null`);
      if (error) throw error;
      rows.push(...(data as Row[]));
    }
    if (library.length > 0) {
      if (sources === null) {
        const enabled = await client.from("campaign_enabled_sources").select("source_slug").eq("campaign_id", campaignId);
        if (enabled.error) throw enabled.error;
        sources = enabled.data.map((r) => r.source_slug as string);
      }
      if (sources.length > 0) {
        const { data, error } = await client.from("library_roll_tables").select("id, name, dice, entries").in("id", library).in("source", sources);
        if (error) throw error;
        rows.push(...(data as Row[]));
      }
    }
    last = rows.map(namedTableFrom);
    found.push(...last);
  }
  return found;
}
