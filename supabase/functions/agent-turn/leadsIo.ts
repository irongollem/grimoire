// The database half of a character's leads (#1419 story 4a; the rules are in `_shared/agent/leads.ts`): the work it
// can offer and the rumours it has heard, read with the service role for one speaking character. Every read names the
// campaign, so an id from another campaign finds nothing.

import type { SupabaseClient } from "@supabase/supabase-js";
import { toPlainText } from "../_shared/ai-prompt.ts";
import {
  leadsSection, offeredBy, placeAndAbove, rumourCandidates, rumoursHeard, type OpenQuest,
} from "../_shared/agent/leads.ts";

/** More open quests than this in one campaign are not read: a character's leads are a handful, not the whole book. */
const QUESTS_READ = 200;

type Row = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * The "Work you can offer" and "Talk you have heard" block for one character, "" when it has none. Two rounds of
 * reads, each in parallel: the open quests, the quests in play and (only for a character with a place) the place
 * tree; then the entry beats of the quests whose rumour this character could have heard.
 */
export async function loadLeads(admin: SupabaseClient, campaignId: string, characterId: string, placeId: string | null): Promise<string> {
  const [quests, running, threads, places] = await Promise.all([
    admin
      .from("quests")
      .select("id, title, summary, giver_npc_id, location_id, entry_beat_id")
      .eq("campaign_id", campaignId)
      .in("status", ["undiscovered", "active"])
      .order("created_at", { ascending: true })
      .limit(QUESTS_READ),
    // Begun means any runtime row or thread at all (as `hooksIo.ts`): a rumour is talk about work nobody has taken up, and a
    // quest whose thread ended or went idle is not that.
    admin.from("quest_runtime_state").select("quest_id").eq("campaign_id", campaignId),
    admin.from("quest_threads").select("quest_id").eq("campaign_id", campaignId),
    placeId === null ? Promise.resolve({ data: [] as Row[], error: null }) : admin.from("locations").select("id, parent_id").eq("campaign_id", campaignId),
  ]);
  if (quests.error) throw quests.error;
  if (running.error) throw running.error;
  if (threads.error) throw threads.error;
  if (places.error) throw places.error;

  const open: OpenQuest[] = ((quests.data ?? []) as Row[]).flatMap((r) => {
    const id = str(r.id);
    return id === null ? [] : [{ id, title: str(r.title) ?? "", summary: str(r.summary), giverId: str(r.giver_npc_id), locationId: str(r.location_id), entryBeatId: str(r.entry_beat_id) }];
  });
  const inPlay = new Set([...((running.data ?? []) as Row[]), ...((threads.data ?? []) as Row[])].flatMap((r) => (str(r.quest_id) === null ? [] : [r.quest_id as string])));
  const parentOf = new Map<string, string | null>(((places.data ?? []) as Row[]).flatMap((r) => (str(r.id) === null ? [] : [[r.id as string, str(r.parent_id)] as [string, string | null]])));

  const offered = offeredBy(characterId, open).map((q) => ({ ...q, takenUp: inPlay.has(q.id) }));
  const candidates = rumourCandidates({ characterId, quests: open, inPlay, here: placeAndAbove(placeId, parentOf) });
  let rumours: string[] = [];
  if (candidates.length > 0) {
    const beats = await admin
      .from("quest_beats")
      .select("id, rumor_text")
      .eq("campaign_id", campaignId)
      .eq("visibility", "rumored")
      .in("id", candidates.flatMap((q) => (q.entryBeatId === null ? [] : [q.entryBeatId])));
    if (beats.error) throw beats.error;
    const texts = new Map<string, string>(
      ((beats.data ?? []) as Row[]).flatMap((r) => {
        const text = toPlainText(str(r.rumor_text)).trim();
        return str(r.id) === null || text === "" ? [] : [[r.id as string, text] as [string, string]];
      }),
    );
    rumours = rumoursHeard(candidates, texts);
  }
  return leadsSection({ offered, rumours });
}
