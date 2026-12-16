// agent-leave (#1021): the player leaves the AI table. The rules are `handler.ts`'s; this file wires the database.
// The session is ended and the note written through the caller's own client, so the database checks they are the
// campaign's DM; the service role only reads and marks the conversation, which no client may write.
import { loadSittingFacts } from "../_shared/agent/sittingFacts.ts";
import { loadTurnsInReach } from "../_shared/agent/turnsInReach.ts";
import { serve } from "std/http/server.ts";
import { createClient } from "@supabase/supabase-js";
import { withCors } from "../_shared/cors.ts";
import { setPressureClock } from "../_shared/agent/pressureClock.ts";
import { resolveAgentProvider, loadModelPrice, loadAgentCalibration } from "../_shared/agent/providerIo.ts";
import { saveAgentSummary } from "../_shared/agent/conversation/turnStore.ts";
import { withCreditHold } from "../_shared/pipeline/creditHold.ts";
import { summariseSitting, SITTING_SUMMARY_REASON, type SittingSummaryDeps } from "./sittingSummary.ts";
import { foldIfDue, npcLedger } from "../_shared/agent/memoryLedgerIo.ts";
import { creditsForUsd, usableCalibration, usdForSteps } from "../_shared/agent/metering.ts";
import { allowsCall } from "../_shared/aiCalls.ts";
import { shownNpcName } from "../_shared/npcProfile.ts";
import { foldKeptMemories } from "./foldKept.ts";
import { npcFoldLine } from "../_shared/agent/npcPromptLayers.ts";
import { leaveTable, type AgentLeaveDeps, type LeaveSession } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/**
 * Whether the campaign's AI choice still lets a model write (#1449). Leaving a sitting works whatever it says; only the
 * summary and the folding of memories are model calls, and they are skipped when the owner has moved off Everything.
 */
async function mayWrite(campaignId: string): Promise<boolean> {
  const { data, error } = await admin.from("campaigns").select("ai_level").eq("id", campaignId).maybeSingle();
  if (error) throw error;
  return data !== null && allowsCall(data.ai_level, "agent-leave");
}

serve(withCors(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return new Response("Unauthorized", { status: 401 });
  const supabase = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return new Response("Unauthorized", { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON body." });
  }

  const deps: AgentLeaveDeps = {
    async loadSession(sessionId): Promise<LeaveSession | null> {
      const { data, error } = await admin
        .from("agent_sessions")
        .select("id, user_id, campaign_id, provider, model, campaign_session_id, opened_play_session, party_member_id, summary, summary_through_seq")
        .eq("id", sessionId)
        .maybeSingle();
      if (error) throw error;
      return data
        ? {
          id: data.id as string,
          user_id: data.user_id as string,
          campaign_id: data.campaign_id as string,
          provider: data.provider as string,
          model: data.model as string,
          campaign_session_id: (data.campaign_session_id as string | null) ?? null,
          opened_play_session: data.opened_play_session === true,
          party_member_id: (data.party_member_id as string | null) ?? null,
          summary: (data.summary as string | null) ?? null,
          summary_through_seq: Number(data.summary_through_seq),
        }
        : null;
    },

    // Conditional on `left_at is null`, so of two leaves at once only one is told it got there first.
    async markLeft(sessionId): Promise<boolean> {
      const { data, error } = await admin
        .from("agent_sessions")
        .update({ left_at: new Date().toISOString() })
        .eq("id", sessionId)
        .is("left_at", null)
        .select("id");
      if (error) throw error;
      return (data ?? []).length > 0;
    },

    endPressure: (sessionId, campaignId) => setPressureClock(admin, { agentSessionId: sessionId, campaignId }, null),

    async openPlaySessionId(campaignId): Promise<string | null> {
      const { data, error } = await supabase
        .from("campaign_sessions")
        .select("id")
        .eq("campaign_id", campaignId)
        .not("started_at", "is", null)
        .is("ended_at", null)
        .limit(1);
      if (error) throw error;
      return data && data.length > 0 ? (data[0].id as string) : null;
    },

    async endPlaySession(campaignId): Promise<void> {
      const { error } = await supabase.rpc("end_campaign_session", { p_campaign_id: campaignId });
      if (error) throw error;
    },

    // The caller's own conversation (the handler has checked): its messages, read as stored.
    async loadTurns(sessionId) {
      // In reach only (`turnsInReach.ts`): what is unfinished is the newest business, and a table may be months long.
      const { data, error } = await admin.from("agent_sessions").select("summary_through_seq").eq("id", sessionId).maybeSingle();
      if (error) throw error;
      return loadTurnsInReach(admin, sessionId, data ? Number(data.summary_through_seq) : 0);
    },

    // Into the same ledger a character's memories live in. The ids came out of stored tool results, so each is
    // checked to be a character of this campaign before anything is written.
    async keepUnfinished(session, unfinished) {
      const ids = [...new Set(unfinished.map((u) => u.characterId))];
      const known = await admin.from("npcs").select("id").in("id", ids).eq("campaign_id", session.campaign_id);
      if (known.error) throw known.error;
      const inCampaign = new Set((known.data ?? []).map((n) => n.id as string));
      const rows = unfinished
        .filter((u) => inCampaign.has(u.characterId))
        .map((u) => ({
          npc_id: u.characterId,
          campaign_id: session.campaign_id,
          user_id: session.user_id,
          kind: "event",
          // The writers' default by kind: only a promise, a believed lie or a secret is pinned, and this is none.
          keystone: false,
          body: u.body,
          session_id: session.campaign_session_id,
          ai_provenance: { generatorType: "agent_turn_memory", provider: session.provider, model: session.model, generatedAt: new Date().toISOString(), edited: false },
        }));
      if (rows.length === 0) return;
      const { error } = await admin.from("npc_memories").insert(rows);
      if (error) throw error;
    },

    // Each character written to may now have enough memories to fold into its summary (#1021). The player pays, on the
    // sitting's own ledger reason; a refused hold or a missing price folds nothing, and the memories stay for next time.
    async foldKept(session, npcIds) {
      if (!(await mayWrite(session.campaign_id))) return;
      const resolved = await resolveAgentProvider(admin);
      if (resolved === null || resolved.provider.callModel === null) return;
      const { callModel, provider: by, model } = resolved.provider;
      const price = await loadModelPrice(admin, model);
      const calibration = usableCalibration(await loadAgentCalibration(admin));
      if (price === null || calibration === null) return;
      const { data, error } = await admin.from("npcs").select("id, name, disguise_name, is_revealed").in("id", npcIds).eq("campaign_id", session.campaign_id);
      if (error) throw error;
      const npcs = new Map((data ?? []).map((n) => [n.id as string, n as { id: string; name: string; disguise_name: string | null; is_revealed: boolean }]));
      await withCreditHold(admin, { payerId: user.id, reason: SITTING_SUMMARY_REASON, cost: 1 }, async (hold) => {
        await foldKeptMemories({
          npcIds: [...npcs.keys()],
          foldOne: (id) => {
            const npc = npcs.get(id)!;
            return foldIfDue({
              client: admin, owner: npcLedger(id), campaignId: session.campaign_id, userId: session.user_id, name: shownNpcName(npc),
              lineOf: (row) => npcFoldLine(row, npc), callModel, provenance: { provider: by, model },
            });
          },
          bill: (usage) => hold.charge(SITTING_SUMMARY_REASON, {
            cost: Math.max(1, Math.ceil(creditsForUsd(usdForSteps([usage], price), calibration))),
            log: { provider: usage.provider, model: usage.model, input_tokens: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens, output_tokens: usage.outputTokens },
          }),
        });
        return new Response(null, { status: 204 });
      });
    },

    // The platform's text provider (the same one the table's turns use), the model's price, what a credit is worth,
    // and a hold of one credit on the caller: a sitting's summary is a few cents at most, and the whole credits it
    // crosses are charged after the hold is released (`withCreditHold`). The caller's credits, never the platform's.
    async summariseSitting(session, turns, playerName) {
      if (!(await mayWrite(session.campaign_id))) return null;
      const resolved = await resolveAgentProvider(admin);
      const withHold: SittingSummaryDeps["withHold"] = async (work) => {
        let ran = false;
        const response = await withCreditHold(admin, { payerId: user.id, reason: SITTING_SUMMARY_REASON, cost: 1 }, async (hold) => {
          ran = true;
          await work(hold);
          return new Response(null, { status: 204 });
        });
        // A refused hold answers with its own error response and never runs the work.
        return ran && response.ok;
      };
      return summariseSitting({
        // The model that actually answers, so its price is the one read.
        model: resolved === null ? session.model : resolved.provider.model,
        session,
        turns,
        playerName,
        deps: {
          callModel: resolved === null ? null : resolved.provider.callModel,
          loadPrice: (model) => loadModelPrice(admin, model),
          loadCalibration: () => loadAgentCalibration(admin),
          saveSummary: (input) => saveAgentSummary(admin, input),
          withHold,
        },
      });
    },

    loadFacts: (sessionId) => loadSittingFacts(supabase, sessionId),

    async characterName(campaignId, characterId): Promise<string | null> {
      const { data, error } = await supabase
        .from("party_members")
        .select("name")
        .eq("id", characterId)
        .eq("campaign_id", campaignId)
        .maybeSingle();
      if (error) throw error;
      return data && typeof data.name === "string" && data.name.trim() !== "" ? data.name.trim() : null;
    },

    async linkNote(sessionId, noteId) {
      const { error } = await admin.from("agent_sessions").update({ note_id: noteId }).eq("id", sessionId).eq("user_id", user.id);
      if (error) throw error;
    },

    async writeNote({ campaignId, playSessionId, title, content, provenance, audience }): Promise<string> {
      const { data, error } = await supabase
        .from("notes")
        .insert({
          user_id: user.id,
          campaign_id: campaignId,
          title,
          content,
          session_id: playSessionId,
          tags: [],
          audience: audience.audience,
          audience_members: audience.audience_members,
          ai_provenance: provenance,
        })
        .select("id")
        .single();
      if (error) throw error;
      const noteId = data.id as string;
      // It becomes the session's recap only when there is none: `previously()` reads the recap. The note is already
      // written, so a failure here is logged and does not undo the leave.
      if (playSessionId !== null) {
        const claimed = await supabase
          .from("campaign_sessions")
          .update({ recap_note_id: noteId })
          .eq("id", playSessionId)
          .is("recap_note_id", null);
        if (claimed.error) console.error("agent-leave: the note was not named the session's recap:", claimed.error.message);
      }
      return noteId;
    },
  };

  try {
    const outcome = await leaveTable({ userId: user.id, body, deps });
    if (!outcome.ok) return json(outcome.refusal.status, { error: outcome.refusal.error });
    return json(200, outcome.result);
  } catch (error) {
    console.error("agent-leave failed:", error);
    return json(500, { error: "Leaving the table failed. Try again." });
  }
}));
