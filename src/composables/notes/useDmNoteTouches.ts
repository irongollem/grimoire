import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useCampaignSessions } from "@/composables/sessions/useCampaignSessions";
import { fromDynamicTable } from "@/lib/supabaseDynamic";
import { dmNoteNameSource } from "@/lib/dmNotes/registry";
import type { DmNoteTouch } from "@/types/dmNote.types";

type TouchRow = Omit<DmNoteTouch, "name">;

/** The touches whose entity is still there, each with its name as it is now. */
async function named(rows: readonly TouchRow[]): Promise<DmNoteTouch[]> {
  const sources = new Map<string, { table: string; column: "name" | "title"; ids: string[] }>();
  for (const { entity_type, entity_id } of rows) {
    const source = dmNoteNameSource(entity_type, entity_id);
    if (source === null) continue;
    const key = `${entity_type}:${source.table}`;
    const known = sources.get(key);
    if (known === undefined) sources.set(key, { ...source, ids: [entity_id] });
    else known.ids.push(entity_id);
  }
  const names = new Map<string, string>();
  await Promise.all(
    [...sources].map(async ([key, { table, column, ids }]) => {
      const { data, error } = await fromDynamicTable(table).select(`id, ${column}`).in("id", ids);
      if (error) throw error;
      const type = key.slice(0, key.indexOf(":"));
      for (const row of data as unknown as Record<string, string>[]) names.set(`${type}:${row.id}`, row[column]);
    }),
  );
  return rows.flatMap((row) => {
    const name = names.get(`${row.entity_type}:${row.entity_id}`);
    return name === undefined ? [] : [{ ...row, name }];
  });
}

const NONE: readonly DmNoteTouch[] = Object.freeze([]);

/**
 * The entities the DM wrote notes on in the current window: since the running
 * session began, else during the run session that ended last. No window, no
 * entries. The live session is only the open row, so the last ended one comes
 * from the session log (#985); a session logged by hand never ran, has no
 * start, and so cannot be the window.
 *
 * `enabled` is the caller's visibility: the scratchpad is mounted on every DM
 * page but closed by default, and neither the session log nor the touches are
 * read until its panel is on screen (#999). A disabled query still serves what
 * another surface cached.
 */
export function useDmNoteTouches(enabled: () => boolean = () => true) {
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  const { session, isRunning } = useCampaignSession();
  const log = useCampaignSessions({ enabled: () => enabled() && !isRunning.value });

  const lastEnded = computed(() => {
    let latest: { start: string; end: string } | null = null;
    for (const row of log.data.value ?? []) {
      if (!row.started_at || !row.ended_at) continue;
      if (!latest || row.ended_at > latest.end) latest = { start: row.started_at, end: row.ended_at };
    }
    return latest;
  });

  const window = computed(() => {
    const open = session.value;
    if (isRunning.value && open?.started_at) return { start: open.started_at, end: null, label: "This session" };
    const last = lastEnded.value;
    if (last) return { start: last.start, end: last.end, label: "Last session" };
    return { start: null, end: null, label: null };
  });

  const query = useQuery({
    queryKey: computed(
      () => ["dm-note-touches", campaign.activeCampaignId, window.value.start, window.value.end] as const,
    ),
    queryFn: async (): Promise<DmNoteTouch[]> => {
      const userId = auth.user?.id;
      const campaignId = campaign.activeCampaignId;
      const { start, end } = window.value;
      if (!userId || !campaignId || !start) return [];
      let q = supabase
        .from("dm_note_touches")
        .select("*")
        .eq("user_id", userId)
        .eq("campaign_id", campaignId)
        .gte("touched_at", start);
      if (end) q = q.lte("touched_at", end);
      const { data, error } = await q.order("touched_at", { ascending: false });
      if (error) throw error;
      return named(data as TouchRow[]);
    },
    enabled: () => enabled() && !!auth.user?.id && !!campaign.activeCampaignId && window.value.start !== null,
  });

  const touches = computed<readonly DmNoteTouch[]>(() =>
    window.value.start !== null && query.data.value ? query.data.value : NONE,
  );

  return {
    touches,
    label: computed(() => window.value.label),
    loading: query.isLoading,
  };
}
