import { computed } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { reportHandledError } from "@/lib/observability/sentry";
import { queueNoteEmbedding } from "@/composables/notes/useNotes";
import { REVEALS_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";
import { dropLoggedSession } from "@/composables/campaign/useCampaignSession";
import { sortSessionLog } from "@/lib/sessions/sessionPrefill";
import { isHeld, plannedSessions } from "@/lib/sessions/sessionSchedule";
import { SESSION_AVAILABILITY_KEY } from "@/composables/sessions/useSessionSchedule";
import { SESSION_LEARNED_KEY } from "@/lib/sessions/learned";
import type { CampaignSession, SessionPlanInsert, SessionPlanUpdate } from "@/types/session.types";

export const CAMPAIGN_SESSIONS_KEY = "campaign-sessions";

async function fetchSessionRows(cid: string | null): Promise<CampaignSession[]> {
  if (cid === null) throw new Error("useCampaignSessions fetched without a campaign");
  const { data, error } = await supabase.from("campaign_sessions").select("*").eq("campaign_id", cid);
  if (error) throw error;
  return sortSessionLog(data as CampaignSession[]);
}

/** One fetch under one key; the hooks below only choose which rows of it they want. */
function useSessionRows<T = CampaignSession[]>(options: { enabled?: () => boolean }, select?: (rows: CampaignSession[]) => T) {
  const campaign = useCampaignStore();
  return useQuery({
    queryKey: computed(() => [CAMPAIGN_SESSIONS_KEY, campaign.activeCampaignId] as const),
    queryFn: ({ queryKey: [, cid] }) => fetchSessionRows(cid),
    select,
    enabled: () => !!campaign.activeCampaignId && (options.enabled?.() ?? true),
  });
}

const heldOnly = (rows: CampaignSession[]) => rows.filter(isHeld);
const plansOnly = (rows: CampaignSession[]) => plannedSessions(rows);

/**
 * The DM's session log: the evenings that HAPPENED (started, or logged with a `played_on`), newest first by when
 * they were played. Planned sessions are not in it; use `useAllCampaignSessions` or `useSessionPlans` for those.
 * Any event on the table invalidates it, through the campaign subscription in `useCampaignLiveSync`.
 * `enabled` lets a surface mounted app-wide (a dialog) read the log only while it is open.
 */
export function useCampaignSessions(options: { enabled?: () => boolean } = {}) {
  return useSessionRows(options, heldOnly);
}

/** Every row of `campaign_sessions` for the active campaign, planned and held, newest first: the timeline and the detail page. */
export function useAllCampaignSessions(options: { enabled?: () => boolean } = {}) {
  return useSessionRows(options);
}

/** The planned sessions (upcoming and missed), soonest first. */
export function useSessionPlans(options: { enabled?: () => boolean } = {}) {
  return useSessionRows(options, plansOnly);
}

/** What may be edited on any session row: its label, the day it was played, and its plan. */
export type SessionEdit = SessionPlanUpdate & { played_on?: string | null };

export function useUpdateCampaignSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, update }: { id: string; update: SessionEdit }): Promise<CampaignSession> => {
      const { data, error } = await supabase
        .from("campaign_sessions")
        .update(update)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data as CampaignSession;
    },
    onSuccess: (_row, { id, update }) => {
      void queryClient.invalidateQueries({ queryKey: [CAMPAIGN_SESSIONS_KEY] });
      if (update.number !== undefined || update.title !== undefined) void reembedSessionNotes(id);
    },
  });
}

/**
 * A note's embed text carries its session's number ("Session N"), so renumbering
 * or retitling a session leaves its notes' embeddings stale. Queue each for re-embedding;
 * unchanged hashes cost nothing at the edge function.
 */
async function reembedSessionNotes(sessionId: string): Promise<void> {
  const { data, error } = await supabase.from("notes").select("id").eq("session_id", sessionId);
  if (error) {
    reportHandledError(error, "reembedSessionNotes", { sessionId });
    return;
  }
  for (const note of data) queueNoteEmbedding(note.id);
}

export function useDeleteCampaignSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      // RLS turns a delete the caller may not make into "0 rows", not an error. Read back what went, so a refused
      // cancel says so instead of looking done and leaving the session on everyone's schedule (#1437 review).
      const { data, error } = await supabase.from("campaign_sessions").delete().eq("id", id).select("id");
      if (error) throw error;
      if (data.length === 0) throw new Error("That session could not be removed. Ask the campaign's owner.");
      return id;
    },
    onSuccess: (id) => {
      dropLoggedSession(id);
      void queryClient.invalidateQueries({ queryKey: [CAMPAIGN_SESSIONS_KEY] });
      // A planned session takes its RSVPs with it (cascade).
      void queryClient.invalidateQueries({ queryKey: [SESSION_AVAILABILITY_KEY] });
    },
  });
}

/**
 * Folds `absorbId` into `keepId` (merge_campaign_sessions): its note, encounters,
 * RSVPs and everything learned move across, the kept row takes the
 * number, title, date and run it lacked, and the absorbed row is deleted.
 */
export function useMergeCampaignSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ keepId, absorbId }: { keepId: string; absorbId: string }): Promise<CampaignSession> => {
      const { data, error } = await supabase.rpc("merge_campaign_sessions", { p_keep: keepId, p_absorb: absorbId });
      if (error) throw error;
      return data as CampaignSession;
    },
    onSuccess: (_row, { keepId, absorbId }) => {
      dropLoggedSession(absorbId);
      // Everything that hung off the absorbed row now hangs off the kept one.
      for (const key of [CAMPAIGN_SESSIONS_KEY, "notes", "session-facts", REVEALS_KEY, SESSION_LEARNED_KEY]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      void reembedSessionNotes(keepId);
    },
  });
}

export interface PastSessionInput {
  number: number | null;
  title: string | null;
  played_on: string;
}

/** A session played before the app, or off it: logged by hand, never started. */
export function useCreatePastSession() {
  const campaign = useCampaignStore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: PastSessionInput): Promise<CampaignSession> => {
      const campaignId = campaign.activeCampaignId;
      if (!campaignId) throw new Error("A past session needs an active campaign");
      const { data, error } = await supabase
        .from("campaign_sessions")
        .insert({ ...input, campaign_id: campaignId, started_at: null })
        .select()
        .single();
      if (error) throw error;
      return data as CampaignSession;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [CAMPAIGN_SESSIONS_KEY] });
    },
  });
}

/**
 * Plans a session: inserts a `campaign_sessions` row that has not started. Returns the row (callers announce and
 * email by its id). Plan edits go through `useUpdateCampaignSession`, deleting a plan through
 * `useDeleteCampaignSession`.
 */
export function useScheduleSession() {
  const campaign = useCampaignStore();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SessionPlanInsert): Promise<CampaignSession> => {
      const campaignId = campaign.activeCampaignId;
      if (!campaignId) throw new Error("A scheduled session needs an active campaign");
      const { data, error } = await supabase
        .from("campaign_sessions")
        .insert({ ...input, campaign_id: campaignId })
        .select()
        .single();
      if (error) throw error;
      return data as CampaignSession;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [CAMPAIGN_SESSIONS_KEY] });
    },
  });
}

/** "We played it": a missed planned session becomes a played one, on the day it was planned for. */
export function useMarkSessionPlayed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (session: Pick<CampaignSession, "id" | "scheduled_on">): Promise<CampaignSession> => {
      if (session.scheduled_on === null) throw new Error("Only a planned session can be marked played");
      const { data, error } = await supabase
        .from("campaign_sessions")
        .update({ played_on: session.scheduled_on })
        .eq("id", session.id)
        .select()
        .single();
      if (error) throw error;
      return data as CampaignSession;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [CAMPAIGN_SESSIONS_KEY] });
    },
  });
}
