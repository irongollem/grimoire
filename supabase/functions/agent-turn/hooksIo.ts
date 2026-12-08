// The database half of the table's Hooks (#1419 story 4b; the rules are in `_shared/agent/hooks.ts`): the campaign's
// quests nobody has begun, read with the service role. Every read names the campaign, so an id from another
// campaign finds nothing.

import type { SupabaseClient } from "@supabase/supabase-js";
import { chooseHooks, type Hook } from "../_shared/agent/hooks.ts";
import { placeAndAbove } from "../_shared/agent/leads.ts";
import { shownNpcName } from "../_shared/npcProfile.ts";

/** More open quests than this in one campaign are not read: the hooks shown are a handful. */
const QUESTS_READ = 200;

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * The hooks to show this turn: quests not yet completed or failed, with an entry beat to open at, and no thread
 * or runtime row at all, the nearest to the party's place first. Throws on a failed read; the caller fails open.
 */
export async function loadHooks(admin: SupabaseClient, campaignId: string, placeId: string | null): Promise<Hook[]> {
  const [quests, running, threads, places] = await Promise.all([
    admin
      .from("quests")
      .select("id, title, giver_npc_id, location_id, entry_beat_id")
      .eq("campaign_id", campaignId)
      .in("status", ["undiscovered", "active"])
      .order("created_at", { ascending: true })
      .limit(QUESTS_READ),
    // Any runtime row or thread at all means the quest was begun: a thread that ended or went idle leaves the quest
    // active, and offering it again would open a second thread at its entry beat.
    admin.from("quest_runtime_state").select("quest_id").eq("campaign_id", campaignId),
    admin.from("quest_threads").select("quest_id").eq("campaign_id", campaignId),
    admin.from("locations").select("id, name, parent_id").eq("campaign_id", campaignId),
  ]);
  if (quests.error) throw quests.error;
  if (running.error) throw running.error;
  if (threads.error) throw threads.error;
  if (places.error) throw places.error;

  const inPlay = new Set([...((running.data ?? []) as Row[]), ...((threads.data ?? []) as Row[])].flatMap((r) => (str(r.quest_id) === null ? [] : [r.quest_id as string])));
  const open = ((quests.data ?? []) as Row[]).filter((r) => str(r.id) !== null && str(r.entry_beat_id) !== null && !inPlay.has(r.id as string));
  if (open.length === 0) return [];

  const placeRows = (places.data ?? []) as Row[];
  const parentOf = new Map<string, string | null>(placeRows.flatMap((r) => (str(r.id) === null ? [] : [[r.id as string, str(r.parent_id)] as [string, string | null]])));
  const placeName = new Map<string, string>(placeRows.flatMap((r) => (str(r.id) === null || str(r.name) === null ? [] : [[r.id as string, r.name as string] as [string, string]])));

  const giverIds = [...new Set(open.flatMap((r) => (str(r.giver_npc_id) === null ? [] : [r.giver_npc_id as string])))];
  const givers = new Map<string, string>();
  if (giverIds.length > 0) {
    const found = await admin.from("npcs").select("id, name, disguise_name, is_revealed").eq("campaign_id", campaignId).in("id", giverIds);
    if (found.error) throw found.error;
    for (const n of (found.data ?? []) as Row[]) {
      if (str(n.id) === null || str(n.name) === null) continue;
      // A disguised character is named by the disguise: the narrator is not told the true name until the reveal.
      givers.set(n.id as string, shownNpcName({ name: n.name as string, disguise_name: str(n.disguise_name), is_revealed: n.is_revealed === true }));
    }
  }

  const hooks: Hook[] = open.map((r) => {
    const at = str(r.location_id);
    const by = str(r.giver_npc_id);
    return {
      questId: r.id as string,
      title: str(r.title) ?? "",
      giver: by === null ? null : (givers.get(by) ?? null),
      place: at === null ? null : (placeName.get(at) ?? null),
      placeId: at,
      entryBeatId: r.entry_beat_id as string,
    };
  });
  return chooseHooks(hooks.filter((h) => h.title !== ""), [...placeAndAbove(placeId, parentOf)]);
}
