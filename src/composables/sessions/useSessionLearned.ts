import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { REVEALS_KEY } from "@/lib/campaignLiveSync/registry";
import { useParty } from "@/composables/party/useParty";
import { useCampaignStore } from "@/stores/campaign";
import type { Audience } from "@/types/audience.types";
import {
  SESSION_LEARNED_KEY,
  shapeLearned,
  type CombatRow,
  type CreatureRow,
  type LearnedEntry,
  type LearnedRaw,
  type QuestStepRow,
  type RevealRow,
} from "@/lib/sessions/learned";


/** A PostgREST embed arrives as an object, or a one-item array in some shapes. */
function embeddedName(value: unknown, column: string): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (typeof row !== "object" || row === null) return null;
  const name = (row as Record<string, unknown>)[column];
  return typeof name === "string" && name.trim() ? name : null;
}

interface RevealDbRow {
  id: string;
  npc_id: string | null;
  location_id: string | null;
  document_id: string | null;
  party_member_id: string;
  revealed_at: string;
  approximate: boolean;
  session_id: string | null;
  npcs: unknown;
  locations: unknown;
  scriptorium_documents: unknown;
}

/** One read of the reveals log, split into people, places and handouts by which column is set. */
async function fetchReveals(
  campaignId: string,
  sessionId: string | null,
): Promise<{ person: RevealRow[]; place: RevealRow[]; handout: RevealRow[] }> {
  const data = await fetchAllRows<RevealDbRow>((from, to) => {
    const base = supabase
      .from("reveals")
      .select(
        "id, npc_id, location_id, document_id, party_member_id, revealed_at, approximate, session_id, npcs(name), locations(name), scriptorium_documents(title)",
      )
      .eq("campaign_id", campaignId);
    return (sessionId === null ? base.is("session_id", null) : base.eq("session_id", sessionId))
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: RevealDbRow[] | null; error: PostgrestError | null }>;
  });
  const out = { person: [] as RevealRow[], place: [] as RevealRow[], handout: [] as RevealRow[] };
  for (const r of data) {
    const common = {
      id: r.id,
      partyMemberId: r.party_member_id,
      revealedAt: r.revealed_at,
      approximate: r.approximate,
      sessionId: r.session_id,
    };
    if (r.npc_id) {
      out.person.push({ ...common, entityId: r.npc_id, name: embeddedName(r.npcs, "name") ?? "Someone" });
    } else if (r.location_id) {
      out.place.push({ ...common, entityId: r.location_id, name: embeddedName(r.locations, "name") ?? "A place" });
    } else if (r.document_id) {
      out.handout.push({
        ...common,
        entityId: r.document_id,
        name: embeddedName(r.scriptorium_documents, "title") ?? "A handout",
      });
    }
  }
  return out;
}

interface CreatureDbRow {
  id: string;
  monster_id: string | null;
  library_monster_id: string | null;
  audience: Audience;
  audience_members: string[];
  discovered_at: string;
  session_id: string | null;
  monsters: unknown;
}

async function fetchCreatures(campaignId: string, sessionId: string | null): Promise<CreatureRow[]> {
  const rows = await fetchAllRows<CreatureDbRow>((from, to) => {
    const base = supabase
      .from("discovered_monsters")
      .select("id, monster_id, library_monster_id, audience, audience_members, discovered_at, session_id, monsters(name)")
      .eq("campaign_id", campaignId);
    return (sessionId === null ? base.is("session_id", null) : base.eq("session_id", sessionId))
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: CreatureDbRow[] | null; error: PostgrestError | null }>;
  });

  const libraryIds = rows.flatMap((r) => (r.library_monster_id ? [r.library_monster_id] : []));
  const libraryNames = new Map<string, string>();
  if (libraryIds.length > 0) {
    const { data: lib, error: libError } = await supabase.from("library_monsters").select("id, name").in("id", libraryIds);
    if (libError) throw libError;
    for (const m of lib as unknown as { id: string; name: string }[]) libraryNames.set(m.id, m.name);
  }

  return rows.flatMap((r) => {
    const entityId = r.monster_id ?? r.library_monster_id;
    if (!entityId) return [];
    const name = r.monster_id ? embeddedName(r.monsters, "name") : libraryNames.get(entityId) ?? null;
    return [{
      id: r.id,
      entityId,
      name: name ?? "A creature",
      audience: r.audience,
      audienceMembers: r.audience_members,
      discoveredAt: r.discovered_at,
      sessionId: r.session_id,
    }];
  });
}

interface QuestDbRow {
  id: string;
  to_quest_id: string;
  to_quest_title: string | null;
  to_beat_title: string | null;
  transition_kind: string;
  created_at: string;
  seq: number;
  session_id: string | null;
}

async function fetchQuestSteps(campaignId: string, sessionId: string | null): Promise<QuestStepRow[]> {
  const data = await fetchAllRows<QuestDbRow>((from, to) => {
    const base = supabase
      .from("quest_beat_transitions")
      .select("id, to_quest_id, to_quest_title, to_beat_title, transition_kind, created_at, seq, session_id")
      .eq("campaign_id", campaignId);
    return (sessionId === null ? base.is("session_id", null) : base.eq("session_id", sessionId))
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: QuestDbRow[] | null; error: PostgrestError | null }>;
  });
  return data.map((r) => ({
    id: r.id,
    questId: r.to_quest_id,
    questTitle: r.to_quest_title?.trim() || "A quest",
    beatTitle: r.to_beat_title,
    transitionKind: r.transition_kind,
    createdAt: r.created_at,
    seq: r.seq,
    sessionId: r.session_id,
  }));
}

interface CombatDbRow {
  id: string;
  encounter_id: string;
  started_at: string | null;
  updated_at: string;
  session_id: string | null;
  encounters: unknown;
}

/** Combat is filed under the session its fight was started in, and is not moved from here. */
async function fetchCombat(campaignId: string, sessionId: string): Promise<CombatRow[]> {
  const { data, error } = await supabase
    .from("encounter_state")
    .select("id, encounter_id, started_at, updated_at, session_id, encounters(name)")
    .eq("campaign_id", campaignId)
    .eq("session_id", sessionId);
  if (error) throw error;
  return (data as unknown as CombatDbRow[]).map((r) => ({
    id: r.id,
    encounterId: r.encounter_id,
    name: embeddedName(r.encounters, "name") ?? "A fight",
    whenIso: r.started_at ?? r.updated_at,
    sessionId: r.session_id,
  }));
}

async function fetchLearned(campaignId: string, sessionId: string | null): Promise<LearnedRaw> {
  const [{ person, place, handout }, creatures, quests, combat] = await Promise.all([
    fetchReveals(campaignId, sessionId),
    fetchCreatures(campaignId, sessionId),
    fetchQuestSteps(campaignId, sessionId),
    sessionId === null ? Promise.resolve([]) : fetchCombat(campaignId, sessionId),
  ]);
  return { person, place, handout, creatures, quests, combat };
}

/**
 * What the party learned, for one session (`sessionId`) or for none
 * (`null`: the unsorted list). The query key starts with `session-learned`,
 * which the campaign channel invalidates when a reveal-writing table changes.
 */
function useLearned(sessionId: MaybeRefOrGetter<string | null>) {
  const campaign = useCampaignStore();
  const { data: party } = useParty();
  const query = useQuery({
    queryKey: computed(() => [SESSION_LEARNED_KEY, campaign.activeCampaignId, toValue(sessionId) ?? "unsorted"] as const),
    queryFn: ({ queryKey: [, cid] }) => {
      if (cid === null) throw new Error("Learned moments fetched without a campaign");
      return fetchLearned(cid, toValue(sessionId));
    },
    enabled: () => !!campaign.activeCampaignId,
  });
  const entries = computed<LearnedEntry[]>(() =>
    query.data.value ? shapeLearned(query.data.value, party.value ?? []) : [],
  );
  return { entries, isLoading: query.isLoading, error: query.error };
}

export function useSessionLearned(sessionId: MaybeRefOrGetter<string>) {
  return useLearned(() => toValue(sessionId));
}

export function useUnsortedLearned() {
  return useLearned(() => null);
}

export interface MoveLearnedInput {
  entries: readonly LearnedEntry[];
  /** The session to file them under; null takes them out of any session. */
  sessionId: string | null;
}

/** Updates `session_id` on every row behind the entries, the one column a DM may change. */
export function useMoveLearned() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ entries, sessionId }: MoveLearnedInput): Promise<void> => {
      const refs = entries.flatMap((e) => e.recordRefs);
      const results = await Promise.all(
        refs.map((ref) => supabase.from(ref.table).update({ session_id: sessionId }).match({ ...ref.match })),
      );
      for (const { error } of results) {
        if (error) throw error;
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [SESSION_LEARNED_KEY] });
      // The same reveal rows back the log's people counts and the unsorted count.
      void queryClient.invalidateQueries({ queryKey: [REVEALS_KEY] });
    },
  });
}

export type FileSharedInput =
  | {
      table: "reveals";
      entityColumn: "npc_id" | "location_id" | "document_id";
      entityId: string;
      memberIds: readonly string[];
      sessionId: string;
    }
  | { table: "discovered_monsters"; id: string; sessionId: string };

/**
 * Files what a DM has just shared under a session: the share itself has
 * resolved, so its reveal rows exist (they are written in the same transaction
 * by trigger) and only need their session set. A reveal already in this
 * session is left as it is.
 */
export function useFileShared() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: FileSharedInput): Promise<void> => {
      if (input.table === "discovered_monsters") {
        const { error } = await supabase
          .from("discovered_monsters")
          .update({ session_id: input.sessionId })
          .eq("id", input.id);
        if (error) throw error;
        return;
      }
      const { error } = await supabase
        .from(input.table)
        .update({ session_id: input.sessionId })
        .eq(input.entityColumn, input.entityId)
        .in("party_member_id", [...input.memberIds])
        .or(`session_id.is.null,session_id.neq.${input.sessionId}`);
      if (error) throw error;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [SESSION_LEARNED_KEY] });
      // The same reveal rows back the log's people counts and the unsorted count.
      void queryClient.invalidateQueries({ queryKey: [REVEALS_KEY] });
    },
  });
}
