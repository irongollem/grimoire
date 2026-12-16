// agent-turn (#1205): runs one turn of a conversation with the AI table and streams it.
//
// The rules are `handler.ts`'s; this file wires the database, the provider and the MCP tools to them. The gates
// run before the stream opens so a refusal is a real status code; the turn itself runs inside the stream.
import type { AgentProvider } from "../_shared/agent/providerIo.ts";
import { loadTurnsInReach } from "../_shared/agent/turnsInReach.ts";
import { countStrikes } from "./strikesIo.ts";
import { giveHandout, loadHandouts, loadPicture, loadPlace } from "./showIo.ts";
import { CHILD_TURN_THRESHOLDS, readsAsChild, tableViolenceOf } from "../_shared/agent/conduct.ts";
import { belongingsText, MAX_BELONGINGS, type Belonging } from "../_shared/agent/belongings.ts";
import { MAX_PEOPLES } from "../_shared/agent/peoples.ts";
import { lineKey } from "../_shared/agent/lineKey.ts";
import { serve } from "std/http/server.ts";
import { createClient } from "@supabase/supabase-js";
import { SPEECH_KEY_PROVIDERS, speechEnvFrom, voicesOn } from "../_shared/speech.ts";
import { tableAiEnabled } from "../_shared/featureAccess.ts";
import { generationRefusal } from "../_shared/accountGate.ts";
import { isCampaignDm } from "../_shared/campaignAccess.ts";
import { fetchPlatformKeys } from "../_shared/platform-keys.ts";
import { recordFreeGeneration, type CreditLogFields } from "../_shared/credits.ts";
import { serveUser } from "../_shared/pipeline/serveUser.ts";
import { jsonError, readJsonBody } from "../_shared/pipeline/respond.ts";
import { settleHandedOff, withCreditHold, type JobLedger } from "../_shared/pipeline/creditHold.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { makeTextScreenIo } from "./campaignTextScreen.ts";
import { screenChatText } from "../_shared/moderation.ts";
import { callTool, listTools } from "../_shared/mcp/tools.ts";
import type { ToolContext } from "../_shared/mcp/tools.ts";
import { ENTITY_TYPES } from "../_shared/mcp/registry.ts";
import { companionProfile, companionSpeaks, type Companion } from "../_shared/agent/companions.ts";
import { hazardFromRow, type KeptHazard } from "../_shared/agent/hazard.ts";
import { agentToolsFrom, bindTools, SOLO_TABLE_TOOLS, TABLE_REFUSED_TYPES } from "../_shared/agent/mcpTools.ts";
import { buildNpcProfile, NPC_PROFILE_COLUMNS, shownNpcName, type NpcProfileRow } from "../_shared/npcProfile.ts";
import { campaignToday } from "../_shared/npcAge.ts";
import { dateTextFor, todayText } from "../_shared/agent/today.ts";
import { loadSceneMemories } from "./memoryIo.ts";
import { loadSiteState } from "./siteIo.ts";
import { decideInvention, loadPendingInventions } from "./inventionIo.ts";
import { BESIDE_MAX, PLACES_MAX, CHARACTERS_MAX, type SceneView } from "../_shared/agent/scene.ts";
import { formatNpcPromptLayers, loadNpcPromptLayers, memberFoldLine, npcFoldLine } from "../_shared/agent/npcPromptLayers.ts";
import type { AgentUsage } from "../_shared/agent/types.ts";
import { foldIfDue, loadLedger, memberLedger, npcLedger } from "../_shared/agent/memoryLedgerIo.ts";
import type { AiProvenance } from "../_shared/provenance/types.ts";
import { loadPartyMember } from "../_shared/agent/characterIo.ts";
import { secureDie } from "../_shared/serverRoll.ts";
import type { RecordedFact } from "../_shared/agent/record.ts";
import { revealToCharacter, sharePlace } from "./revealIo.ts";
import { revealRoom, seatParty, setPartyPlace } from "./partyMoveIo.ts";
import { makeHandsStore } from "./handsIo.ts";
import { abandonFight, finishFight, layFightLoot, loadFights, setFight, setPursuit, startFight, statlessFighters } from "./fightIo.ts";
import { loadPlayerSheets } from "../_shared/fightPlayerSheets.ts";
import type { Prologue } from "../_shared/agent/prologue.ts";
import { loadAgentCalibration, loadModelPrice, resolveAgentProvider } from "../_shared/agent/providerIo.ts";
import { loadLeads } from "./leadsIo.ts";
import { applyQuestMove, loadQuests } from "./questIo.ts";
import { loadHooks } from "./hooksIo.ts";
import { CANON_JUDGE_TIMEOUT_MS, narrationJudgeFor } from "./narrationJudge.ts";
import { canonStore } from "./canonIo.ts";
import { EmbeddingProviderConfigError, resolveEmbeddingProvider } from "../_shared/embeddings.ts";
import type { TurnRow } from "../_shared/agent/transcript.ts";
import { beginTurn } from "./handler.ts";
import { candidateFactIds, factFailure, NEWEST_FACTS, openFacts, recordFrom, recordTies, sessionIdsOf, sessionNumbers } from "./recordRows.ts";
import { sceneFrom } from "./sceneRows.ts";
import { hitPointsWrite } from "../_shared/agent/hitPoints.ts";
import { makeTableMap, paintTableMap, placeHasMap, writePlaceMap } from "./mapMakeIo.ts";
import { makePaintDeps, uploadPlainMapPicture } from "./mapPaintIo.ts";
import { travelMapFrom } from "./travelRows.ts";
import { rollableTables } from "../_shared/agent/travel.ts";
import { loadNestedTables } from "./nestedTablesIo.ts";
import { loadTravelMapLine } from "./travelMapIo.ts";
import { eatOnTheRoad } from "./rationsIo.ts";
import { consumeBack, downtimeEnabled, loadPreppedBacks, mintSeedItem } from "./downtimeIo.ts";
import { isPresence, type Presence } from "../../../src/aiTable/public/seats.ts";
import { afterUse, AI_SPEAKS_COLUMNS, asCompanion, characterInsert, characterRewrite, companionMemoriesText, foundCharacters, isUntouchedTableCharacter, memoryRowsFor, seatedCompanionRows, seatRows } from "./characterRows.ts";
import { escapeLike } from "./likeEscape.ts";
import { nameCore } from "../_shared/agent/nameCheck.ts";
import { openedSession, prologueFrom, sessionRow, tonightsStart } from "./sessionRows.ts";
import { appendAgentTurns, saveAgentSummary } from "../_shared/agent/conversation/turnStore.ts";
import { insertAgentSession } from "../_shared/agent/conversation/session.ts";
import { eventStreamResponse, refusalResponse } from "../_shared/agent/conversation/stream.ts";
import type { AgentEvent, AgentTurnDeps, CampaignRow, Refusal, SessionRow } from "./turnTypes.ts";
import { STOP_POLL_MS, stopTurn, TURN_STALE_MS } from "./turnRun.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

/** The campaign's date for the turn's state. A calendar that will not word it costs the date for a turn, never the turn. */
function dateOrNull(row: Record<string, unknown>): string | null {
  try {
    return todayText(row);
  } catch (error) {
    console.error("agent-turn: wording the campaign's date failed:", error);
    return null;
  }
}

const SESSION_COLUMNS = "id, user_id, kind, campaign_id, summary, summary_through_seq, campaign_session_id, pressure_clock_id, party_member_id, opened_play_session, left_at, pending_roll, fight_encounter_id, pursuit_encounter_id, updated_at, turn_started_at, stop_requested_at";

async function loadStoredSession(sessionId: string): Promise<SessionRow | null> {
  const { data, error } = await admin.from("agent_sessions").select(SESSION_COLUMNS).eq("id", sessionId).maybeSingle();
  if (error) throw error;
  return data ? sessionRow(data) : null;
}

/** The sitting's mark of a turn running, written with the service role (`20261202145920`). */
const turnRun: AgentTurnDeps["turnRun"] = {
  pollMs: STOP_POLL_MS,
  // One conditional write, so two turns sent at once cannot both claim the sitting; a mark older than the stale
  // limit is a turn that died and is taken over. Also clears a Stop left over from the turn before.
  //
  // Counted, never `.select()`ed: PostgREST applies a mutation's filters a second time to the rows it returns, so
  // the `or` on `turn_started_at` is checked again against the value just written. With `.select("id")` that column
  // is not in the returned rows and every claim failed with 42703; with it selected, the row just claimed no longer
  // matches and the claim read as refused while the sitting stayed marked. The count is of rows the update touched.
  async begin(sessionId) {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - TURN_STALE_MS).toISOString();
    const { count, error } = await admin
      .from("agent_sessions")
      .update({ turn_started_at: now.toISOString(), stop_requested_at: null }, { count: "exact" })
      .eq("id", sessionId)
      .or(`turn_started_at.is.null,turn_started_at.lt.${staleBefore}`);
    if (error) throw error;
    return count === 1;
  },
  async end(sessionId) {
    const { error } = await admin.from("agent_sessions").update({ turn_started_at: null }).eq("id", sessionId);
    if (error) throw error;
  },
  async requestStop(sessionId) {
    const { error } = await admin.from("agent_sessions").update({ stop_requested_at: new Date().toISOString() }).eq("id", sessionId).not("turn_started_at", "is", null);
    if (error) throw error;
  },
  async stopRequested(sessionId) {
    const { data, error } = await admin.from("agent_sessions").select("stop_requested_at").eq("id", sessionId).maybeSingle();
    if (error) throw error;
    return data !== null && data.stop_requested_at !== null;
  },
};

serve(serveUser(async ({ user, req, report, userClient: supabase }) => {
  const body = await readJsonBody(req);
  if (body === null) return jsonError(400, "invalid_body", "The request is not valid.");

  // Stop is a request, not the end of the connection: the turn runs to its end on the server whoever is listening,
  // and reads this from its own sitting (`turnRun.ts`). It stays in this function because it needs the same sign-in
  // and the same sitting row, and no model, no hold and none of the table's tools.
  if (body.stop === true) {
    const refusal = await stopTurn({ userId: user.id, sessionId: body.sessionId, deps: { loadSession: (id) => loadStoredSession(id), now: () => Date.now(), turnRun } });
    return refusal === null ? new Response(null, { status: 204 }) : refusalResponse(refusal);
  }

  // The tools run as the caller, through their own RLS client, exactly as the MCP server runs them. The service
  // client is made only when `roll` asks for it (its server_rolled stamp, which RLS can never let a caller write).
  let service: ReturnType<typeof createClient> | undefined;
  const ctx: ToolContext = {
    supabase,
    userId: user.id,
    email: user.email,
    serviceClient: () => {
      service ??= createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      return service;
    },
  };

  // What resolveProvider found, kept for the moderation key.
  let moderationKey: string | null = null;
  let rawCampaign: Record<string, unknown> | null = null;
  // The campaign the conversation is in, set when the handler loads it; the tools are pinned to it.
  let pinnedCampaignId: string | null = null;

  // The party members of a campaign that one of its members holds (`campaign_members.party_member_id`).
  async function claimedMembers(campaignId: string): Promise<Set<string>> {
    const claims = await admin.from("campaign_members").select("party_member_id").eq("campaign_id", campaignId).not("party_member_id", "is", null);
    if (claims.error) throw claims.error;
    return new Set((claims.data ?? []).map((c) => c.party_member_id as string));
  }

  // A party member as a speaker: only one the AI may speak for (their player said so, or nobody plays them:
  // `aiMaySpeak`) and whose sheet says who they are (`companionSpeaks`). Anyone else is "no such speaker", and the narrator tells what they do instead.
  async function loadCompanionSpeaker(campaignId: string, memberId: string) {
    const flag = await admin.from("party_members").select(`id, ${AI_SPEAKS_COLUMNS}`).eq("id", memberId).eq("campaign_id", campaignId).maybeSingle();
    if (flag.error) throw flag.error;
    if (!flag.data) return null;
    const member = await loadPartyMember(admin, campaignId, memberId);
    if (member === null) return null;
    const claim = await admin.from("campaign_members").select("id").eq("campaign_id", campaignId).eq("party_member_id", memberId).limit(1);
    if (claim.error) throw claim.error;
    const companion: Companion = asCompanion(member, flag.data, (claim.data ?? []).length > 0);
    if (!companionSpeaks(companion)) return null;
    const [lived, carried] = await Promise.all([
      loadLedger(admin, memberLedger(memberId), campaignId),
      // Their own pack, as the narrator reads the played character's: a companion knows what it carries too.
      admin.from("party_inventory").select("name, quantity").eq("campaign_id", campaignId).eq("carried_by", memberId).gt("quantity", 0).order("name").limit(MAX_BELONGINGS + 1),
    ]);
    if (carried.error) throw carried.error;
    return {
      id: member.id,
      shownName: member.name,
      profile: `${companionProfile(companion)}\n\n${belongingsText((carried.data ?? []) as Belonging[])}`,
      memories: companionMemoriesText(lived),
    };
  }

  // One read of the platform keys a turn may use: the judging model's, for both judges, and the speech services',
  // for whether lines get a voice key. A failed read answers none (`fetchPlatformKeys`), so the judges and the voices
  // are simply off for the turn rather than failing it.
  const turnKeys = fetchPlatformKeys(admin, ["typesafe", ...SPEECH_KEY_PROVIDERS]);
  // The running turn's ledger, for the free lines its judges and the canon lookup write (platform-paid, never the
  // player's). Set while the stream's run is settling; outside it (nothing is held then) the line is written directly.
  let runLedger: JobLedger | null = null;
  const freeLine = (reason: string, log: CreditLogFields): Promise<void> => {
    if (runLedger !== null) {
      runLedger.free(reason, log);
      return Promise.resolve();
    }
    return recordFreeGeneration(admin, user.id, reason, log);
  };

  // Time moves as the caller (the campaign's own update policy decides who may), forwards or, in a correction, back.
  const moveDate = async (fn: "advance_campaign_date" | "rewind_campaign_date", campaignId: string, days: number) => {
    const { data, error } = await supabase.rpc(fn, { p_campaign_id: campaignId, p_days: days });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : null;
    const date = campaignToday({ current_year: row?.year, current_month: row?.month, current_day: row?.day });
    if (date === null) throw new Error(`${fn} returned no date`);
    // A calendar that will not word the day costs the chat line, never the date that has moved.
    let text: string | null = null;
    try {
      text = dateTextFor(rawCampaign)(date.year, date.month, date.day);
    } catch (wording) {
      console.error("agent-turn: wording the new date failed:", wording);
    }
    return { date, text };
  };

  const deps: AgentTurnDeps = {
    async accountRefusal(userId): Promise<Refusal | null> {
      // Fail closed: a conversation with a model is not something to allow on a lookup that could not be made.
      const refusal = await generationRefusal(admin, userId, { failClosed: true });
      if (!refusal) return null;
      const detail = await refusal.json().catch(() => ({}));
      return { status: refusal.status, error: typeof detail?.error === "string" ? detail.error : "refused" };
    },

    async loadCampaign(campaignId): Promise<CampaignRow | null> {
      const { data, error } = await admin
        .from("campaigns")
        .select("id, user_id, name, ai_level, table_violence, game_system, current_year, current_month, current_day, calendar_id, custom_calendar, current_location_id")
        .eq("id", campaignId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      rawCampaign = data;
      pinnedCampaignId = data.id as string;
      return {
        id: data.id,
        user_id: data.user_id,
        name: data.name,
        game_system: data.game_system,
        current_location_id: (data.current_location_id as string | null) ?? null,
        table_violence: tableViolenceOf(data.table_violence),
        ai_on: await tableAiEnabled(admin, data),
        today: dateOrNull(data),
        date: campaignToday(data),
      };
    },

    isDm: (campaign, userId) => isCampaignDm(admin, campaign, userId),
    now: () => Date.now(),

    // The campaign's own hazard of that name first, then the library's: what exists is used before anything is made.
    async findHazard(campaignId, name): Promise<KeptHazard | null> {
      const exact = escapeLike(name);
      const columns = "name, effect_description, save_type, save_dc, damage_entries";
      const own = await admin.from("traps").select(columns).eq("campaign_id", campaignId).ilike("name", exact).limit(1).maybeSingle();
      if (own.error) throw own.error;
      if (own.data) return hazardFromRow(own.data, "campaign");
      const shared = await admin.from("library_traps").select(columns).ilike("name", exact).limit(1).maybeSingle();
      if (shared.error) throw shared.error;
      return shared.data ? hazardFromRow(shared.data, "library") : null;
    },

    // A record of the campaign like any hazard the DM writes in Dungeon Craft, marked as made at the AI table.
    async makeHazard({ campaignId, userId, provider, model }, hazard): Promise<void> {
      const { error } = await admin.from("traps").insert({
        user_id: userId,
        campaign_id: campaignId,
        name: hazard.name,
        trap_type: "Environmental",
        effect_description: hazard.effect,
        save_type: hazard.save,
        save_dc: hazard.dc,
        damage_entries: hazard.damage,
        damage_immunities: [],
        ai_provenance: { generatorType: "agent_table_hazard", provider, model, generatedAt: new Date().toISOString(), edited: false },
      });
      if (error) throw error;
    },

    loadSession: (sessionId) => loadStoredSession(sessionId),
    turnRun,

    // Through the caller's own client: `start_campaign_session` is the function the app's Start button calls, it
    // checks that the caller is this campaign's DM, and it returns the open session untouched when there is one
    // (a DM already running an evening keeps it, and the table joins it). Otherwise it starts tonight's planned
    // evening, as Start would (`tonightsStart`), else a new session with the next number.
    async openPlaySession(campaignId): Promise<{ id: string; opened: boolean } | null> {
      // Read before the call: the function answers the open session untouched, so the answer alone cannot say who started it.
      const { data: running, error: runningError } = await supabase
        .from("campaign_sessions")
        .select("id")
        .eq("campaign_id", campaignId)
        .not("started_at", "is", null)
        .is("ended_at", null)
        .limit(1);
      if (runningError) throw runningError;
      const { data: rows, error: rowsError } = await supabase
        .from("campaign_sessions")
        .select("id, number, title, scheduled_on, scheduled_time, replaces_date, started_at, played_on")
        .eq("campaign_id", campaignId);
      if (rowsError) throw rowsError;
      const { data: cadence, error: cadenceError } = await supabase
        .from("session_cadences")
        .select("*")
        .eq("campaign_id", campaignId)
        .maybeSingle();
      if (cadenceError) throw cadenceError;
      // The server's day (UTC). That is the planned date of a European evening; a late evening further west may
      // already be tomorrow in UTC, and then the table starts a new session rather than a wrong plan.
      const today = new Date().toISOString().slice(0, 10);
      const { data, error } = await supabase.rpc("start_campaign_session", {
        p_campaign_id: campaignId,
        ...tonightsStart(rows, cadence, today),
      });
      if (error) throw error;
      return openedSession(data, running);
    },

    async createSession({ userId, campaignId, provider, model, campaignSessionId, openedPlaySession, partyMemberId, narratorVoice }): Promise<SessionRow> {
      return sessionRow(await insertAgentSession(admin, {
        kind: "solo_table",
        userId,
        campaignId,
        provider,
        model,
        columns: SESSION_COLUMNS,
        extra: {
          campaign_session_id: campaignSessionId,
          opened_play_session: openedPlaySession,
          party_member_id: partyMemberId,
          // Left out when the page named none, so the column's own default decides and is said in one place.
          ...(narratorVoice === null ? {} : { narrator_voice: narratorVoice }),
        },
      }));
    },

    loadTurns: (sessionId, summaryThroughSeq) => loadTurnsInReach(admin, sessionId, summaryThroughSeq),

    rateLimit: (userId) => checkRateLimit(admin, userId, "agent_turn"),

    // The campaign's text provider, the model's price and what a credit is worth: the same lookups a told recap
    // uses (`_shared/agent/providerIo.ts`).
    async resolveProvider(): Promise<AgentProvider | null> {
      if (!rawCampaign) return null;
      const resolved = await resolveAgentProvider(admin);
      if (resolved === null) return null;
      moderationKey = resolved.moderationKey;
      return resolved.provider;
    },

    loadPrice: (model) => loadModelPrice(admin, model),

    loadCalibration: () => loadAgentCalibration(admin),

    async isFlagged(message) {
      const verdict = await screenChatText(message, { apiKey: moderationKey, admin, userId: user.id, surface: "agent_turn" });
      return verdict?.flagged === true;
    },

    // What the screen refused of this account's own messages, lately. Only what they sent counts: a turn of the
    // Dungeon Master's that was withheld is not the player's strike.
    strikes: (userId) => countStrikes(admin, userId, Date.now()),

    async isFlaggedOutput(text, childTookPart) {
      const verdict = await screenChatText(text, {
        apiKey: moderationKey,
        admin,
        userId: user.id,
        surface: "agent_turn_output",
        tighter: childTookPart ? CHILD_TURN_THRESHOLDS : undefined,
      });
      return verdict?.flagged === true;
    },

    campaignText: makeTextScreenIo(admin, { apiKey: () => moderationKey, userId: user.id }),

    async anyChild(campaignId, characterIds) {
      const { data, error } = await admin.from("npcs").select("age").eq("campaign_id", campaignId).in("id", characterIds);
      if (error) throw error;
      return (data ?? []).some((row) => readsAsChild(typeof row.age === "string" ? row.age : null));
    },

    // The hold outlasts the response: taken here, handed off to the stream, settled by its run (`settleHandedOff`).
    withHold: (userId, credits, work) => withCreditHold(admin, { payerId: userId, reason: "agent_turn", cost: credits, report }, work),
    settle: (userId, ids, work) =>
      settleHandedOff(admin, { payerId: userId, ids, report }, async (ledger) => {
        runLedger = ledger;
        try {
          return await work(ledger);
        } finally {
          runLedger = null;
        }
      }),

    appendTurns: (sessionId, afterSeq, rows: TurnRow[], credits) => appendAgentTurns(admin, sessionId, afterSeq, rows, credits),

    saveSummary: (input) => saveAgentSummary(admin, input),

    // One character, for its own call: the same profile and memory block the Voice Coach sends, so a disguised
    // character's true name is withheld here as it is there. Read with the service role after the handler has
    // checked the caller is this campaign's DM; the campaign filter is in the query, so an id from another
    // campaign is simply not found.
    async loadSpeaker(campaignId, characterId) {
      const { data, error } = await admin
        .from("npcs")
        .select(`${NPC_PROFILE_COLUMNS}, location_id`)
        .eq("id", characterId)
        .eq("campaign_id", campaignId)
        .maybeSingle();
      if (error) throw error;
      // Not a character of the campaign's: one of the party, perhaps, played while their own player is away.
      if (!data) return loadCompanionSpeaker(campaignId, characterId);
      const npc = data as unknown as NpcProfileRow & { location_id: string | null };
      const [memories, carried, leads] = await Promise.all([
        loadNpcPromptLayers(admin, npc.id, campaignId),
        admin.from("npc_inventory").select("name, quantity").eq("npc_id", npc.id).eq("campaign_id", campaignId).order("name").limit(MAX_BELONGINGS + 1),
        // The work it offers and the talk it has heard (#1419 story 4a): what stops it sending the party to a place the campaign lacks.
        loadLeads(admin, campaignId, npc.id, npc.location_id),
      ]);
      if (carried.error) throw carried.error;
      const belongings = belongingsText((carried.data ?? []) as Belonging[]);
      return {
        id: npc.id,
        leads,
        shownName: shownNpcName(npc),
        profile: `${buildNpcProfile(npc, campaignToday(rawCampaign))}\n\n${belongings}`,
        memories: formatNpcPromptLayers(memories, npc),
      };
    },

    loadCharacter: (campaignId, characterId) => loadPartyMember(admin, campaignId, characterId),
    loadPlayerSheets: (campaignId, memberIds) => loadPlayerSheets(admin, campaignId, memberIds),

    async loadCompanions(campaignId, playedId, sessionId) {
      const { data, error } = await admin.from("party_members").select(`id, ${AI_SPEAKS_COLUMNS}`).eq("campaign_id", campaignId).order("sort_order", { ascending: true });
      if (error) throw error;
      const claimed = await claimedMembers(campaignId);
      // This sitting's seats: a member with none (a sitting from before seats) takes the default one.
      const seats = await admin.from("agent_session_seats").select("party_member_id, presence").eq("session_id", sessionId);
      if (seats.error) throw seats.error;
      const seatOf = new Map<string, Presence>();
      for (const seat of seats.data ?? []) if (isPresence(seat.presence)) seatOf.set(seat.party_member_id, seat.presence);
      // Away members are no companions at all, so they are dropped before the cap counts them.
      const present = seatedCompanionRows(data ?? [], playedId, claimed, seatOf);
      const loaded = await Promise.all(present.map(async ({ row, aiSpeaks }) => {
        const member = await loadPartyMember(admin, campaignId, row.id as string);
        return member === null ? null : { ...member, aiSpeaks };
      }));
      return loaded.filter((c): c is Companion => c !== null);
    },

    async saveSeats({ sessionId, userId, campaignId, playedId, chosen }) {
      const { data, error } = await admin.from("party_members").select(`id, ${AI_SPEAKS_COLUMNS}`).eq("campaign_id", campaignId);
      if (error) throw error;
      const rows = seatRows({ sessionId, userId, members: data ?? [], claimedIds: await claimedMembers(campaignId), playedId, chosen });
      if (rows.length === 0) return;
      const { error: insertError } = await admin.from("agent_session_seats").insert(rows);
      if (insertError) throw insertError;
    },

    // A place of this campaign and who is in it. One more than the trim keeps of each list, so the trim can tell the
    // narrator there are more. The campaign filter is in every query: an id from another campaign is not found.
    async loadScene(campaignId, locationId): Promise<SceneView | null> {
      const { data: place, error } = await admin
        .from("locations")
        .select("id, parent_id, name, location_type, description")
        .eq("id", locationId)
        .eq("campaign_id", campaignId)
        .maybeSingle();
      if (error) throw error;
      if (!place) return null;
      const [parent, children, people, siblings] = await Promise.all([
        place.parent_id
          ? admin.from("locations").select("name").eq("id", place.parent_id).eq("campaign_id", campaignId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        admin.from("locations").select("id, name").eq("parent_id", place.id).eq("campaign_id", campaignId)
          .order("name", { ascending: true }).limit(PLACES_MAX + 1),
        admin.from("npcs").select("id, name, occupation, disguise_name, is_revealed").eq("location_id", place.id)
          .eq("campaign_id", campaignId).order("name", { ascending: true }).limit(CHARACTERS_MAX + 1),
        // The rooms beside this one: the other places inside the same place.
        place.parent_id
          ? admin.from("locations").select("id, name").eq("parent_id", place.parent_id).eq("campaign_id", campaignId).neq("id", place.id)
            .order("name", { ascending: true }).limit(BESIDE_MAX + 1)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (siblings.error) throw siblings.error;
      if (parent.error) throw parent.error;
      if (children.error) throw children.error;
      if (people.error) throw people.error;
      return sceneFrom(place, parent.data, siblings.data ?? [], children.data ?? [], people.data ?? [], await placeHasMap(admin, campaignId, place.id as string));
    },

    async setPendingRoll(sessionId, campaignId, pending): Promise<void> {
      const { error } = await admin
        .from("agent_sessions")
        .update({ pending_roll: pending })
        .eq("id", sessionId)
        .eq("campaign_id", campaignId);
      if (error) throw error;
    },

    // Into the same ledger the DM and the Voice Coach write, so the NPC's page shows them and the character's next
    // call reads them. `campaign_id` is set from the NPC by the table's own trigger; the filter on the NPC's
    // campaign is here because the ids came out of a model's tool call.
    async saveMemories({ campaignId, userId, provider, model, memories, campaignSessionId }) {
      const ids = [...new Set(memories.map((m) => m.characterId))];
      // The ids came out of a model's tool call: each is kept only where it is a character, or a party member, of
      // this campaign, and goes to that one's own ledger.
      const [known, party] = await Promise.all([
        admin.from("npcs").select("id").in("id", ids).eq("campaign_id", campaignId),
        admin.from("party_members").select("id").in("id", ids).eq("campaign_id", campaignId),
      ]);
      if (known.error) throw known.error;
      if (party.error) throw party.error;
      const npcIds = new Set((known.data ?? []).map((n) => n.id as string));
      const memberIds = new Set((party.data ?? []).map((n) => n.id as string));
      const provenance: AiProvenance = {
        generatorType: "agent_turn_memory",
        provider,
        model,
        generatedAt: new Date().toISOString(),
        edited: false,
      };
      const { npcRows, memberRows } = memoryRowsFor({ memories, npcIds, memberIds, campaignId, userId, campaignSessionId, provenance });
      if (npcRows.length > 0) {
        const { error } = await admin.from("npc_memories").insert(npcRows);
        if (error) throw error;
      }
      if (memberRows.length > 0) {
        const { error } = await admin.from("party_member_memories").insert(memberRows);
        if (error) throw error;
      }
    },

    async loadAcquaintances(campaignId, partyMemberIds) {
      if (partyMemberIds.length === 0) return [];
      const { data, error } = await admin
        .from("character_acquaintances")
        .select("npc_id, party_member_id")
        .eq("campaign_id", campaignId)
        .in("party_member_id", [...partyMemberIds]);
      if (error) throw error;
      return (data ?? []).map((row) => ({ npcId: row.npc_id as string, partyMemberId: row.party_member_id as string }));
    },

    // `user_id` is set to the campaign's owner: the admin client has no auth.uid() to default it from. The ids are the
    // server's own, but each is kept only where it is a character and a party member of this campaign.
    async saveAcquaintances({ campaignId, userId, pairs }) {
      if (pairs.length === 0) return;
      const [npcs, party] = await Promise.all([
        admin.from("npcs").select("id").eq("campaign_id", campaignId).in("id", pairs.map((p) => p.npcId)),
        admin.from("party_members").select("id").eq("campaign_id", campaignId).in("id", pairs.map((p) => p.partyMemberId)),
      ]);
      if (npcs.error) throw npcs.error;
      if (party.error) throw party.error;
      const npcIds = new Set((npcs.data ?? []).map((n) => n.id as string));
      const memberIds = new Set((party.data ?? []).map((n) => n.id as string));
      const rows = pairs
        .filter((p) => npcIds.has(p.npcId) && memberIds.has(p.partyMemberId))
        .map((p) => ({ campaign_id: campaignId, user_id: userId, npc_id: p.npcId, party_member_id: p.partyMemberId }));
      if (rows.length === 0) return;
      const { error } = await admin.from("character_acquaintances").upsert(rows, { onConflict: "npc_id,party_member_id", ignoreDuplicates: true });
      if (error) throw error;
    },

    // Each character that remembered something folds its oldest memories into its summary when a fold is due. The ids
    // came out of a model's tool call, so each is kept only where it is a character, or a party member, of this
    // campaign. One character's failure is logged and does not stop the others.
    async foldMemories({ campaignId, userId, characterIds, callModel, provider }) {
      const [known, party] = await Promise.all([
        admin.from("npcs").select("id, name, disguise_name, is_revealed").in("id", characterIds).eq("campaign_id", campaignId),
        admin.from("party_members").select("id, name").in("id", characterIds).eq("campaign_id", campaignId),
      ]);
      if (known.error) throw known.error;
      if (party.error) throw party.error;
      const usages: AgentUsage[] = [];
      const run = async (fold: () => Promise<AgentUsage | null>, who: string): Promise<void> => {
        try {
          const usage = await fold();
          if (usage !== null) usages.push(usage);
        } catch (error) {
          console.error(`agent-turn: folding the memories of ${who} failed:`, error);
        }
      };
      for (const npc of known.data ?? []) {
        const identity = { name: npc.name as string, disguise_name: npc.disguise_name as string | null, is_revealed: npc.is_revealed === true };
        await run(
          () => foldIfDue({
            client: admin, owner: npcLedger(npc.id as string), campaignId, userId, name: shownNpcName(identity), callModel, provenance: provider,
            lineOf: (row) => npcFoldLine(row, identity),
          }),
          npc.id as string,
        );
      }
      for (const member of party.data ?? []) {
        await run(
          () => foldIfDue({
            client: admin, owner: memberLedger(member.id as string), campaignId, userId, name: member.name as string, callModel, provenance: provider,
            lineOf: memberFoldLine,
          }),
          member.id as string,
        );
      }
      return usages;
    },

    // The record. Read and written through the caller's own client, never the service role: the database refuses a
    // tie to a row of another campaign only when the writer is a signed-in user, and a model chose these ids.
    // Candidates are what is tied to this place or these people, plus the campaign's newest facts, so something
    // filed just now about somewhere else still reaches the narrator.
    async loadRecord(campaignId, about): Promise<RecordedFact[]> {
      const ties = recordTies(about);
      const [linked, newest] = await Promise.all([
        ties === null
          ? Promise.resolve({ data: [] as Array<{ fact_id: string }>, error: null })
          : supabase.from("story_fact_links").select("fact_id").eq("campaign_id", campaignId).or(ties),
        supabase.from("story_facts").select("id").eq("campaign_id", campaignId).is("struck_at", null)
          .order("created_at", { ascending: false }).limit(NEWEST_FACTS),
      ]);
      if (linked.error) throw linked.error;
      if (newest.error) throw newest.error;
      const ids = candidateFactIds(linked.data ?? [], newest.data ?? []);
      if (ids.length === 0) return [];

      const [facts, closers] = await Promise.all([
        supabase.from("story_facts").select("id, body, known_to_player, session_id, created_at, struck_at")
          .eq("campaign_id", campaignId).in("id", ids),
        supabase.from("story_facts").select("supersedes_id, struck_at").eq("campaign_id", campaignId).in("supersedes_id", ids),
      ]);
      if (facts.error) throw facts.error;
      if (closers.error) throw closers.error;
      const open = openFacts(facts.data ?? [], closers.data ?? []);

      const sessionIds = sessionIdsOf(open);
      let numbers = new Map<string, number>();
      if (sessionIds.length > 0) {
        const { data, error } = await supabase.from("campaign_sessions").select("id, number")
          .eq("campaign_id", campaignId).in("id", sessionIds);
        if (error) throw error;
        numbers = sessionNumbers(data ?? []);
      }

      return recordFrom(open, numbers);
    },

    async fileFact({ campaignId, campaignSessionId, agentSessionId, provider, model, fact, about, hidden, closes }) {
      const provenance: AiProvenance = {
        generatorType: "agent_turn_fact",
        provider,
        model,
        generatedAt: new Date().toISOString(),
        edited: false,
      };
      const { data, error } = await supabase
        .from("story_facts")
        .insert({
          campaign_id: campaignId,
          session_id: campaignSessionId,
          agent_session_id: agentSessionId,
          body: fact,
          known_to_player: !hidden,
          supersedes_id: closes,
          source: "table",
          ai_provenance: provenance,
        })
        .select("id")
        .single();
      if (error || !data) {
        console.error("agent-turn: filing a fact failed:", error);
        // A `closes` that is not a fact of this campaign is the one failure the narrator can fix.
        return { error: factFailure(closes, error?.code) };
      }
      const factId = data.id as string;
      if (about.length > 0) {
        const { error: linkError } = await supabase.from("story_fact_links").insert(
          about.map((a) => ({ fact_id: factId, campaign_id: campaignId, kind: a.type, [`${a.type}_id`]: a.id })),
        );
        if (linkError) {
          console.error("agent-turn: tying a fact failed:", linkError);
          // Never leave a fact without the ties it was filed with: it would never be found again.
          const { error: undoError } = await supabase.from("story_facts").delete().eq("id", factId).eq("campaign_id", campaignId);
          if (undoError) console.error("agent-turn: taking back a fact failed:", undoError);
          return { error: "One of the things the fact is about was not found in this campaign, so nothing was filed. Check the ids." };
        }
      }
      return { id: factId };
    },

    // By name or by disguise, whichever the party knows them under. `%`, `_` and `\` are escaped: the text came
    // out of a model's tool call and must match as written, not as a pattern.
    async findCharacters(campaignId, name) {
      const pattern = `%${escapeLike(name)}%`;
      const columns = "id, name, disguise_name, is_revealed";
      const [byName, byDisguise] = await Promise.all([
        supabase.from("npcs").select(columns).eq("campaign_id", campaignId).ilike("name", pattern).limit(10),
        supabase.from("npcs").select(columns).eq("campaign_id", campaignId).ilike("disguise_name", pattern).limit(10),
      ]);
      if (byName.error) throw byName.error;
      if (byDisguise.error) throw byDisguise.error;
      return foundCharacters(byName.data ?? [], byDisguise.data ?? []);
    },

    // The name check's lookup (#1021): every source a name can already live in, as the caller, in one read each.
    async knownNames(campaignId, candidates) {
      // The extractor only yields letters, spaces, apostrophes and hyphens. Anything else cannot be put in a filter
      // safely and is counted as known, which is the quiet side: no hint.
      const plain = (c: string) => /^[\p{L}][\p{L}'’ -]*$/u.test(c);
      const safe = candidates.filter(plain);
      if (safe.length === 0) return candidates;
      // A record holds the name without its title ("Ashfield" for "Lord Ashfield"), so the core is what is looked for.
      const patterns = (column: string) => safe.map((c) => `${column}.ilike."%${escapeLike(nameCore(c))}%"`).join(",");
      const sources: Array<{ table: string; columns: string[] }> = [
        { table: "npcs", columns: ["name", "disguise_name"] },
        { table: "locations", columns: ["name"] },
        { table: "factions", columns: ["name"] },
        { table: "party_members", columns: ["name"] },
        { table: "deities", columns: ["name"] },
        { table: "story_facts", columns: ["body"] },
      ];
      const reads = await Promise.all(sources.map(async ({ table, columns }) => {
        const { data, error } = await supabase
          .from(table)
          .select(columns.join(", "))
          .eq("campaign_id", campaignId)
          .or(columns.map(patterns).join(","))
          .limit(200);
        if (error) throw error;
        return (data ?? []) as unknown as Array<Record<string, unknown>>;
      }));
      const texts = reads.flat().flatMap((row) => Object.values(row)).filter((v): v is string => typeof v === "string").map((v) => v.toLowerCase());
      const known = new Set(safe.filter((c) => texts.some((t) => t.includes(nameCore(c).toLowerCase()))).map((c) => c.toLowerCase()));
      return candidates.filter((c) => !plain(c) || known.has(c.toLowerCase()));
    },

    // Who is in a room: one read of ids, with no cap (the scene shown to the narrator is cut at 20, a hearing is not).
    async charactersAt(campaignId, placeId) {
      const { data, error } = await admin.from("npcs").select("id").eq("campaign_id", campaignId).eq("location_id", placeId);
      if (error) throw error;
      return (data ?? []).map((r) => r.id as string);
    },

    // Through the caller's own client, so the campaign's rules for an NPC's place apply to this write as to any other.
    // Only a row that is not already there is written: a write that changes nothing would still ring every screen.
    async moveCharacters(campaignId, locationId, characterIds) {
      if (characterIds.length === 0) return;
      const update = supabase.from("npcs").update({ location_id: locationId }).eq("campaign_id", campaignId).in("id", characterIds);
      const { error } = await (locationId === null ? update.not("location_id", "is", null) : update.or(`location_id.is.null,location_id.neq.${locationId}`));
      if (error) throw error;
    },

    revealToCharacter: (input) => revealToCharacter(supabase, input),

    // As the caller, never the service role: the DM's JWT is what makes the arrival trigger mark the room explored.
    moveParty: {
      setPlace: (campaignId, placeId) => setPartyPlace(supabase, campaignId, placeId),
      revealRoom: (campaignId, placeId) => revealRoom(supabase, campaignId, placeId),
      seatParty: (campaignId, placeId, memberIds) => seatParty(supabase, campaignId, placeId, memberIds),
    },

    // Fights: the campaign's own encounters, read and written as the caller; the conversation's row as the server.
    loadFights: (campaignId, locationId, fightEncounterId, pursuitEncounterId) => loadFights(supabase, campaignId, locationId, fightEncounterId, pursuitEncounterId),
    finishFight: (campaignId, encounterId) => finishFight(admin, campaignId, encounterId),
    abandonFight: (campaignId, encounterId) => abandonFight(admin, campaignId, encounterId),
    setPursuit: (sessionId, campaignId, encounterId) => setPursuit(admin, sessionId, campaignId, encounterId),
    // As the caller: what they may read and share is the database's to decide.
    loadHandouts: (campaignId, memberId) => loadHandouts(supabase, campaignId, memberId),
    loadPicture: (campaignId, what, id) => loadPicture(supabase, campaignId, what, id),
    loadPlace: (campaignId, id) => loadPlace(supabase, campaignId, id),
    sharePlace: (input) => sharePlace(supabase, input),
    giveHandout: (campaignId, handoutId, memberId) => giveHandout(supabase, campaignId, handoutId, memberId),
    // Through the caller's client: the DM's own RLS decides which places and roads there are to travel by.
    // Behind the screen, so its fairness is the server's: a uniform whole number from 1 to max.
    rollDie: (max) => secureDie(Math.max(1, Math.trunc(max))),
    // The Interlude at the table (#1222, story 11): through the caller's client, as the DM's own RLS decides.
    downtimeEnabled: (campaignId) => downtimeEnabled(supabase, campaignId),
    loadPreppedBacks: (campaignId) => loadPreppedBacks(supabase, campaignId),
    consumeDowntimeBack: (campaignId, back) => consumeBack(supabase, campaignId, back),
    mintSeedItem: (campaignId, userId, item) => mintSeedItem(supabase, campaignId, userId, item),
    async loadTravelMap(campaignId, gameSystem) {
      const [places, roads, placed, rations, terrains, ways, companions] = await Promise.all([
        supabase.from("locations").select("id, name, parent_id").eq("campaign_id", campaignId),
        supabase.from("location_roads").select("id, from_location_id, to_location_id, distance, hours, unit, name, going, terrain, roll_table_id, roll_table:roll_tables(id, name, dice, entries)").eq("campaign_id", campaignId),
        // The roll tables placed on this campaign's places. A placement has no campaign of its own: its place has.
        supabase.from("location_placements").select("location_id, roll_table:roll_tables!inner(id, name, dice, entries), place:locations!inner(campaign_id)")
          .not("roll_table_id", "is", null).eq("place.campaign_id", campaignId),
        // Whether this campaign counts food (the optional rule "Rations on the Road"; off unless switched on).
        supabase.from("campaign_rules").select("enabled").eq("campaign_id", campaignId).eq("rule_key", "rations").maybeSingle(),
        // The campaign's own terrains and ways of travelling, and its companions' speeds for a way one pulls.
        supabase.from("travel_terrains").select("key, name, factor, sink").eq("campaign_id", campaignId),
        supabase.from("travel_ways").select("key, name, kind, speed_feet, mph, companion_id, at_home, sink, through_the_night").eq("campaign_id", campaignId),
        supabase.from("companions").select("id, speed, speed_line:stat_block->>speed").eq("campaign_id", campaignId),
      ]);
      if (rations.error) throw rations.error;
      if (placed.error) throw placed.error;
      if (places.error) throw places.error;
      if (roads.error) throw roads.error;
      if (terrains.error) throw terrains.error;
      if (ways.error) throw ways.error;
      if (companions.error) throw companions.error;
      const line = await loadTravelMapLine(supabase, campaignId);
      const map = travelMapFrom({ places: places.data ?? [], roads: roads.data ?? [], placed: placed.data ?? [], rations: rations.data, gameSystem, terrains: terrains.data ?? [], ways: ways.data ?? [], companions: companions.data ?? [], line });
      return { ...map, nestedTables: await loadNestedTables(supabase, campaignId, rollableTables(map)) };
    },
    layFightLoot: (campaignId, encounterId, placeId, held) => layFightLoot(admin, campaignId, encounterId, placeId, held),
    startFight: (ctx, plan) => startFight(supabase, admin, ctx, plan),
    setFight: (sessionId, campaignId, encounterId) => setFight(admin, sessionId, campaignId, encounterId),
    statlessFighters: (campaignId, plan) => statlessFighters(supabase, campaignId, plan),
    hands: makeHandsStore(admin),
    eatOnTheRoad: (input) => eatOnTheRoad(admin, input),

    // The campaign filter is in the query: a member of another campaign is not found, and nothing is written.
    async setHitPoints(campaignId, memberId, hitPoints) {
      // Above 0 the death saves reset with it (`hitPointsWrite`).
      const { error } = await admin.from("party_members").update(hitPointsWrite(hitPoints)).eq("id", memberId).eq("campaign_id", campaignId);
      if (error) throw error;
    },

    // One of the thing leaves the character's belongings: the row goes when it was the last. Found by name without
    // regard to case, since the narrator writes the name as it read it.
    async useUpBelonging(campaignId, characterId, thing) {
      const { data, error } = await admin
        .from("npc_inventory")
        .select("id, quantity")
        .eq("npc_id", characterId)
        .eq("campaign_id", campaignId)
        .ilike("name", escapeLike(thing))
        .gt("quantity", 0)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data) return false;
      const after = afterUse(data.quantity as number);
      const write = after.kind === "update"
        ? await admin.from("npc_inventory").update({ quantity: after.quantity }).eq("id", data.id as string)
        : await admin.from("npc_inventory").delete().eq("id", data.id as string);
      if (write.error) throw write.error;
      return true;
    },

    async isTableMadeCharacter(campaignId, characterId) {
      const { data, error } = await supabase.from("npcs").select("ai_provenance").eq("id", characterId).eq("campaign_id", campaignId).maybeSingle();
      if (error) throw error;
      return isUntouchedTableCharacter(data?.ai_provenance);
    },
    // A person the narrator made up, written as the caller: the DM's own RLS and their plan's limit on characters
    // decide, exactly as when they add someone by hand. What is true of them goes into the backstory, which a
    // player never reads; the player's character is shown the person only when it knows of them.
    async introduceCharacter(ctx, intro) {
      const provenance: AiProvenance = {
        generatorType: "agent_turn_character",
        provider: ctx.provider,
        model: ctx.model,
        generatedAt: new Date().toISOString(),
        edited: false,
      };
      if (intro.replaces !== null) {
        // Only a record the table made and nobody has edited: the filter is in the write itself.
        const updated = await supabase
          .from("npcs")
          .update(characterRewrite(intro, provenance))
          .eq("id", intro.replaces)
          .eq("campaign_id", ctx.campaignId)
          .eq("ai_provenance->>generatorType", "agent_turn_character")
          .eq("ai_provenance->>edited", "false")
          .select("id, name")
          .maybeSingle();
        if (updated.error || !updated.data) throw updated.error ?? new Error("the record is no longer the table's to rewrite");
        return { id: updated.data.id as string, name: updated.data.name as string };
      }
      const { data, error } = await supabase
        .from("npcs")
        .insert(characterInsert(ctx, intro, provenance))
        .select("id, name")
        .single();
      if (error || !data) throw error ?? new Error("the record was not written");
      return { id: data.id as string, name: data.name as string };
    },
    // The campaign's own species, by name, read as the caller.
    async loadPeoples(campaignId) {
      const { data, error } = await supabase.from("species").select("name").eq("campaign_id", campaignId).order("name", { ascending: true }).limit(MAX_PEOPLES);
      if (error) throw error;
      return (data ?? []).map((r) => r.name as string);
    },

    // Where the campaign's story begins. Read as the caller (the DM's own rows); "has the story begun" is asked of
    // the server's own tables with the admin client, by campaign.
    async loadPrologue(campaignId): Promise<Prologue | null> {
      const camp = await supabase.from("campaigns").select("opening_quest_id").eq("id", campaignId).maybeSingle();
      if (camp.error) throw camp.error;
      const questId = (camp.data?.opening_quest_id as string | null | undefined) ?? null;
      if (questId === null) return null;
      // Named in the campaign: the column is not a foreign key, so a quest that is gone, or another campaign's, is none.
      const quest = await supabase.from("quests").select("id, entry_beat_id").eq("id", questId).eq("campaign_id", campaignId).maybeSingle();
      if (quest.error) throw quest.error;
      const beatId = (quest.data?.entry_beat_id as string | null | undefined) ?? null;
      if (beatId === null) return null;
      const beat = await supabase.from("quest_beats").select("id, title, staged_at_location_id, read_aloud").eq("id", beatId).eq("campaign_id", campaignId).maybeSingle();
      if (beat.error) throw beat.error;
      if (!beat.data) return null;
      // Begun means a turn was kept at the table in this campaign, by anyone: an empty conversation left by a
      // failed first turn does not count.
      const played = await admin
        .from("agent_turns")
        .select("id, agent_sessions!inner(campaign_id)", { count: "exact", head: true })
        .eq("agent_sessions.campaign_id", campaignId);
      if (played.error) throw played.error;
      return prologueFrom(questId, beatId, beat.data, played.count ?? 0);
    },

    async beginPrologue(campaignId, prologue): Promise<void> {
      const threads = await supabase.from("quest_threads").select("id", { count: "exact", head: true }).eq("quest_id", prologue.questId).eq("campaign_id", campaignId);
      if (threads.error) throw threads.error;
      if ((threads.count ?? 0) > 0) return;
      // The same function the quest screen calls, as the caller: it checks they are the campaign's DM.
      const { error } = await supabase.rpc("open_quest_thread", {
        p_campaign_id: campaignId,
        p_quest_id: prologue.questId,
        p_beat_id: prologue.beatId,
        p_label: "Main",
        p_reason: "The campaign begins",
      });
      if (error) throw error;
    },

    async discardFacts(campaignId, ids) {
      if (ids.length === 0) return;
      const { error } = await supabase.from("story_facts").delete().eq("campaign_id", campaignId).in("id", ids);
      if (error) throw error;
    },

    // Quests: read and written as the caller (the quest functions check the DM); the conversation's own row as the server.
    loadQuests: (campaignId, pressureClockId) => loadQuests(supabase, campaignId, pressureClockId, dateTextFor(rawCampaign)),
    loadHooks: (campaignId, placeId) => loadHooks(admin, campaignId, placeId),
    applyQuestMove: (ctx, move) => applyQuestMove(supabase, admin, ctx, move),
    // Time moves as the caller (the campaign's own update policy decides who may); the chat line is the server's.
    advanceDate: (campaignId, days) => moveDate("advance_campaign_date", campaignId, days),
    // A correction's days taken back: the same caller, the same reading of the new date.
    rewindDate: (campaignId, days) => moveDate("rewind_campaign_date", campaignId, days),
    // As the caller: `make_place_map` is security invoker, so the DM's own RLS decides who may give a place its map.
    makeMap: (campaignId, placeId, plan) =>
      makeTableMap(
        {
          upload: (picture) => uploadPlainMapPicture(admin, user.id, picture),
          write: (write) => writePlaceMap(supabase, write),
          newRequestId: () => crypto.randomUUID(),
        },
        { placeId, plan },
      ),
    paintMap(campaignId, made) {
      const run = paintTableMap(makePaintDeps({ admin, userId: user.id, campaignId, placeId: made.placeId, drawingId: made.drawingId, plainUrl: made.plainUrl, report }), made)
        .then((outcome) => {
          if (outcome !== "painted") console.warn(`agent-turn: the map of ${made.name} stays the plain picture (${outcome}).`);
        })
        .catch((error) => {
          console.error("agent-turn: painting the map failed; the plain picture stays:", error);
        });
      try {
        // @ts-ignore EdgeRuntime is a Deno Deploy global, not in Deno's type defs; it keeps the isolate alive for the painting.
        EdgeRuntime.waitUntil(run);
      } catch (error) {
        console.error("agent-turn: waitUntil failed; the painting runs while the isolate lives:", error);
      }
    },
    async announce(campaignId, text) {
      const { error } = await admin.from("campaign_messages").insert({
        campaign_id: campaignId, user_id: user.id, recipient_user_id: null, sender_name: null, message: text, type: "system", metadata: null,
      });
      if (error) throw error;
    },
    // The site state is read through the service role like the scene (its view has no campaign column, so siteIo.ts
    // scopes it by the campaign's own places); the memories as the caller, like the record: they are the DM's rows.
    loadSiteState: (campaignId, locationId) => loadSiteState(admin, campaignId, locationId),
    loadSceneMemories: (campaignId, characterIds) => loadSceneMemories(supabase, campaignId, characterIds),
    // Inventions as the caller: the owner of an AI table is the campaign's DM (`campaigns_create_dm_membership`), which is
    // what `decide_crafting_invention` checks, and a service role has no `auth.uid()` for it to check.
    loadPendingInventions: (campaignId, memberId) => loadPendingInventions(supabase, campaignId, memberId),
    decideInvention: (ruling) => decideInvention(supabase, ruling),

    // The canon (#1226 story 9): read as the caller (DM-only tables); the nearest-entries function and the world
    // block as the server, for the one campaign the handler has already checked.
    canon: canonStore({
      supabase,
      admin,
      embedQuery: async (query) => {
        const keys = await fetchPlatformKeys(admin, ["openai", "gemini"]);
        let provider;
        try {
          provider = await resolveEmbeddingProvider(admin, { openai: keys.openai ?? null, gemini: keys.gemini ?? null });
        } catch (error) {
          if (error instanceof EmbeddingProviderConfigError) {
            console.error("agent-turn: the canon lookup has no embedding provider:", error.message);
            return null;
          }
          throw error;
        }
        const { vectors, usage } = await provider.embed([query]);
        // The embedding is paid for by the platform and counted like the table's other reads.
        await freeLine("agent_turn", { model: provider.model, provider: usage.provider, input_tokens: usage.input_tokens });
        return { vector: vectors[0], model: provider.model };
      },
    }),
    // The same judge as the narration check, with a tighter wait: a refusal is read inside a tool call.
    judgeCanon: await narrationJudgeFor({
      getKey: async () => (await turnKeys).typesafe,
      record: (log) => freeLine("entity_judgment", log),
      timeoutMs: CANON_JUDGE_TIMEOUT_MS,
    }),

    // Holds back narration that only repeats the characters' lines; null (everything shown) without a judging key.
    judgeNarration: await narrationJudgeFor({
      getKey: async () => (await turnKeys).typesafe,
      record: (log) => freeLine("entity_judgment", log),
    }),

    // The same switch `table-voice` answers to: without it no line is given a key.
    voiceKey:
      voicesOn(speechEnvFrom(await turnKeys, (key) => Deno.env.get(key)))
        ? (sessionId, line) => lineKey(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, sessionId, line)
        : null,

    tools: agentToolsFrom(listTools(), SOLO_TABLE_TOOLS, TABLE_REFUSED_TYPES),
    // Bound per call, because the campaign is only known once the handler has loaded and checked it. Every tool call
    // is pinned to that campaign: the caller's own access covers all the campaigns they run, and a conversation in
    // one of them must not be talked into reading another.
    callTool: (name, input) => {
      if (pinnedCampaignId === null) return Promise.resolve({ content: "The table has no campaign.", isError: true });
      return bindTools((n, args) => callTool(ctx, n, args), SOLO_TABLE_TOOLS, undefined, { campaign_id: pinnedCampaignId }, { refused: TABLE_REFUSED_TYPES, allTypes: ENTITY_TYPES })(name, input);
    },
  };

  const begun = await beginTurn({ userId: user.id, body, deps });
  if (begun.kind === "refused") return refusalResponse(begun.refusal);

  // A refused hold (no credits, a frozen account) is answered here, as JSON, before any stream opens.
  return deps.withHold(user.id, begun.reserve, async (hold) => {
    const reservationIds = hold.handOff();
    // The turn belongs to the server (#1401): it is not given the request's signal, so a tab that leaves, reloads or
    // opens another page does not end it. `waitUntil` keeps the isolate alive for it after the response is gone; a
    // listener that throws on a closed stream costs nothing (`safeEmit`). Stop is the request handled above.
    return eventStreamResponse<AgentEvent>((send) => {
      const work = begun.run(send, undefined, reservationIds);
      try {
        // @ts-ignore EdgeRuntime is a Deno Deploy global, not in Deno's type defs; it keeps the isolate alive for the turn.
        EdgeRuntime.waitUntil(work.catch((error) => console.error("agent-turn: the turn ended with an error:", error)));
      } catch (error) {
        console.error("agent-turn: waitUntil failed; the turn runs while the isolate lives:", error);
      }
      return work;
    });
  });
}));
