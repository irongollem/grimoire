// The database half of quests at the AI table (#1021): reading what is in play and applying a kept turn's moves.
//
// Everything here goes through the CALLER's client, because the quest functions check that `auth.uid()` is the
// campaign's DM and a service role has no such user. The one exception is the conversation's own row, which only the
// server writes, so that update takes the admin client. The rules (what may be named, what is shown, when a clock
// ticks) are in `_shared/agent/quests.ts`; `loadQuests` is tested in `questIo.test.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MAX_PAYOFFS,
  MAX_THREADS,
  type ObjectiveStatus,
  type QuestMove,
  type QuestPayoff,
  type QuestRoute,
  type QuestsInPlay,
  type QuestThread,
} from "../_shared/agent/quests.ts";
import type { DatePoint } from "../_shared/npcAge.ts";
import { shownNpcName } from "../_shared/npcProfile.ts";
import { setPressureClock, type NextPressure } from "../_shared/agent/pressureClock.ts";

type Row = Record<string, unknown>;

function rows(data: unknown): Row[] {
  if (!Array.isArray(data)) throw new Error("expected a list of rows");
  return data.map((r) => {
    if (typeof r !== "object" || r === null) throw new Error("expected a row");
    return r as Row;
  });
}

function text(row: Row, key: string): string {
  const v = row[key];
  if (typeof v !== "string") throw new Error(`${key} is not text`);
  return v;
}

function textOrNull(row: Row, key: string): string | null {
  const v = row[key];
  return typeof v === "string" ? v : null;
}

function whole(row: Row, key: string): number {
  const v = Number(row[key]);
  if (!Number.isInteger(v)) throw new Error(`${key} is not a whole number`);
  return v;
}

const STATUSES: readonly string[] = ["dormant", "pending", "complete", "failed"];

/** The routes out of a thread's current beat, from `get_quest_runtime_context`. Only the fields the narrator needs. */
function routesOf(context: unknown): QuestRoute[] {
  if (typeof context !== "object" || context === null) throw new Error("no runtime context");
  const outgoing = (context as Row).outgoing;
  if (!Array.isArray(outgoing)) return [];
  return outgoing.map((o) => {
    const r = o as Row;
    const gate = r.gate;
    // A route with no gate is open; only a gate that says it is closed closes it.
    const open = typeof gate === "object" && gate !== null ? (gate as Row).is_open !== false : true;
    return {
      edgeId: text(r, "edge_id"),
      label: textOrNull(r, "label"),
      toBeatId: text(r, "beat_id"),
      toBeatTitle: text(r, "beat_title"),
      kind: r.route_kind === "parallel" ? "parallel" : "choice",
      open,
    };
  });
}

/** The payoffs a quest context holds back, as raw rows (event ids, verb, targets, payload); names are resolved later. */
function heldRows(context: unknown): Row[] {
  if (typeof context !== "object" || context === null) throw new Error("no runtime context");
  const held = (context as Row).held;
  return Array.isArray(held) ? held.map((h) => h as Row) : [];
}

function payloadOf(row: Row): Row {
  const p = row.action_payload;
  return typeof p === "object" && p !== null && !Array.isArray(p) ? (p as Row) : {};
}

/** The id columns of an event row that name a character or a place, for one name lookup over every payoff. */
const TARGET_NPC = "target_npc_id";
const TARGET_LOCATION = "target_location_id";

function targetIds(rows: readonly Row[], column: string): string[] {
  return [...new Set(rows.flatMap((r) => (typeof r[column] === "string" ? [r[column] as string] : [])))];
}

interface PayoffNames {
  objectives: Map<string, string>;
  clocks: Map<string, string>;
  quests: Map<string, string>;
  npcs: Map<string, string>;
  locations: Map<string, string>;
}

/** An event row as the narrator is told of it. A name that could not be found is null, so the words stay general. */
function payoffOf(row: Row, names: PayoffNames, dueText: string | null, atBeat: string | null): QuestPayoff {
  const payload = payloadOf(row);
  const id = (column: string): string | null => (typeof row[column] === "string" ? (row[column] as string) : null);
  const named = (map: Map<string, string>, column: string): string | null => {
    const key = id(column);
    return key === null ? null : (map.get(key) ?? null);
  };
  const payloadText = ["text", "message", "title"].map((k) => payload[k]).find((v): v is string => typeof v === "string");
  return {
    eventId: text(row, "event_id"),
    action: text(row, "action"),
    subject:
      named(names.objectives, "target_objective_id") ?? named(names.clocks, "target_clock_id") ?? named(names.npcs, TARGET_NPC) ??
      named(names.quests, "target_quest_id"),
    place: named(names.locations, TARGET_LOCATION),
    text: payloadText === undefined ? null : payloadText,
    step: typeof payload.step === "number" ? payload.step : null,
    to: typeof payload.to === "string" ? payload.to : null,
    atBeat,
    due: dueText,
  };
}

export async function loadQuests(
  client: SupabaseClient,
  campaignId: string,
  pressureClockId: string | null,
  /** Words a calendar day the way the campaign's calendar does. */
  dateText: (year: number, month: number, day: number) => string,
): Promise<QuestsInPlay> {
  const live = await client.rpc("get_campaign_live_quests", { p_campaign_id: campaignId });
  if (live.error) throw live.error;
  const liveRows = rows(live.data);

  // The runtime context is a large document per thread; only the first MAX_THREADS are shown, so only those are read.
  const contexts = await Promise.all(
    liveRows.slice(0, MAX_THREADS).map(async (r) => {
      const res = await client.rpc("get_quest_runtime_context", {
        p_campaign_id: campaignId,
        p_quest_id: text(r, "quest_id"),
        p_thread_id: text(r, "thread_id"),
      });
      if (res.error) throw res.error;
      return { routes: routesOf(res.data), held: heldRows(res.data) };
    }),
  );

  const questIds = [...new Set(liveRows.map((r) => text(r, "quest_id")))];
  const objectives = new Map<string, QuestThread["objectives"]>();
  const clocks = new Map<string, QuestThread["clocks"]>();
  let pressure: QuestsInPlay["pressure"] = null;
  if (questIds.length > 0) {
    const [objRes, clockRes] = await Promise.all([
      client.from("quest_objectives").select("id, quest_id, description, status").in("quest_id", questIds),
      client.from("quest_clocks").select("id, quest_id, label, segments, filled").eq("campaign_id", campaignId).in("quest_id", questIds),
    ]);
    if (objRes.error) throw objRes.error;
    if (clockRes.error) throw clockRes.error;
    for (const o of rows(objRes.data)) {
      const status = text(o, "status");
      if (!STATUSES.includes(status)) throw new Error(`unknown objective status ${status}`);
      const list = objectives.get(text(o, "quest_id")) ?? [];
      list.push({ id: text(o, "id"), description: text(o, "description"), status: status as ObjectiveStatus });
      objectives.set(text(o, "quest_id"), list);
    }
    for (const c of rows(clockRes.data)) {
      const clock = { id: text(c, "id"), label: text(c, "label"), filled: whole(c, "filled"), segments: whole(c, "segments") };
      const list = clocks.get(text(c, "quest_id")) ?? [];
      list.push(clock);
      clocks.set(text(c, "quest_id"), list);
      if (clock.id === pressureClockId) pressure = { clockId: clock.id, label: clock.label, filled: clock.filled, segments: clock.segments };
    }
  }

  // The pressure clock of a quest that is no longer live is still the conversation's clock: read it by id.
  if (pressureClockId !== null && pressure === null) {
    const res = await client.from("quest_clocks").select("id, label, segments, filled")
      .eq("id", pressureClockId).eq("campaign_id", campaignId).maybeSingle();
    if (res.error) throw res.error;
    if (res.data) {
      const c = res.data as Row;
      pressure = { clockId: text(c, "id"), label: text(c, "label"), filled: whole(c, "filled"), segments: whole(c, "segments") };
    }
  }

  // Payoffs logged but not performed. The runtime context lists the held ones (the same for every thread of a quest,
  // so the first read stands for the quest); the delayed ones that have not come due are read from the log, because
  // the context does not carry them.
  const heldRaw = new Map<string, Row[]>();
  liveRows.slice(0, contexts.length).forEach((r, i) => {
    if (!heldRaw.has(text(r, "quest_id"))) heldRaw.set(text(r, "quest_id"), contexts[i].held);
  });
  let delayedRaw: Row[] = [];
  if (questIds.length > 0) {
    const res = await client.from("quest_consequence_events")
      .select("id, quest_id, action, action_payload, target_objective_id, target_npc_id, target_quest_id, target_clock_id, target_location_id, target_faction_id, due_on_year, due_on_month, due_on_day, seq")
      .eq("campaign_id", campaignId).in("quest_id", questIds)
      .is("performed_at", null).is("undone_at", null).is("held_at", null).gt("after_days", 0)
      .order("seq", { ascending: true }).limit(MAX_PAYOFFS * questIds.length + 1);
    if (res.error) throw res.error;
    // The log names its row `id`; the runtime context names the same thing `event_id`.
    delayedRaw = rows(res.data).map((r) => ({ ...r, event_id: r.id }));
  }
  const allRaw = [...[...heldRaw.values()].flat(), ...delayedRaw];
  const npcIds = targetIds(allRaw, TARGET_NPC);
  const placeIds = targetIds(allRaw, TARGET_LOCATION);
  const [npcRes, placeRes] = await Promise.all([
    npcIds.length === 0
      ? Promise.resolve({ data: [] as unknown, error: null })
      : client.from("npcs").select("id, name, disguise_name, is_revealed").eq("campaign_id", campaignId).in("id", npcIds),
    placeIds.length === 0
      ? Promise.resolve({ data: [] as unknown, error: null })
      : client.from("locations").select("id, name").eq("campaign_id", campaignId).in("id", placeIds),
  ]);
  if (npcRes.error) throw npcRes.error;
  if (placeRes.error) throw placeRes.error;
  const names: PayoffNames = {
    objectives: new Map([...objectives.values()].flat().map((o) => [o.id, o.description] as const)),
    clocks: new Map([...clocks.values()].flat().map((c) => [c.id, c.label] as const)),
    quests: new Map(liveRows.map((r) => [text(r, "quest_id"), text(r, "quest_title")] as const)),
    // A disguised character is named by the disguise: the narrator is not told the true name until the reveal.
    npcs: new Map(rows(npcRes.data).map((n) => [text(n, "id"), shownNpcName({ name: text(n, "name"), disguise_name: textOrNull(n, "disguise_name"), is_revealed: n.is_revealed === true })] as const)),
    locations: new Map(rows(placeRes.data).map((l) => [text(l, "id"), text(l, "name")] as const)),
  };
  const heldByQuest = new Map([...heldRaw].map(([q, list]) => [q, list.map((h) => payoffOf(h, names, null, textOrNull(h, "beat_title")))] as const));
  const delayedByQuest = new Map<string, QuestPayoff[]>();
  for (const d of delayedRaw) {
    const day = [d.due_on_year, d.due_on_month, d.due_on_day];
    let due: string | null = null;
    if (day.every((n) => Number.isInteger(n))) {
      // A calendar that will not word the day costs the due date of that line, never the quests.
      try {
        due = dateText(day[0] as number, day[1] as number, day[2] as number);
      } catch (error) {
        console.error("agent-turn: wording a due day failed:", error);
      }
    }
    const list = delayedByQuest.get(text(d, "quest_id")) ?? [];
    list.push(payoffOf(d, names, due, null));
    delayedByQuest.set(text(d, "quest_id"), list);
  }

  const threads: QuestThread[] = liveRows.map((r, i) => {
    const beatId = textOrNull(r, "beat_id");
    const beatTitle = textOrNull(r, "beat_title");
    return {
      questId: text(r, "quest_id"),
      questTitle: text(r, "quest_title"),
      threadId: text(r, "thread_id"),
      threadLabel: textOrNull(r, "thread_label"),
      beat: beatId !== null && beatTitle !== null ? { id: beatId, title: beatTitle } : null,
      // A thread past the shown limit is never named, so its routes were not read.
      routes: i < contexts.length ? contexts[i].routes : [],
      objectives: objectives.get(text(r, "quest_id")) ?? [],
      clocks: clocks.get(text(r, "quest_id")) ?? [],
      held: heldByQuest.get(text(r, "quest_id")) ?? [],
      delayed: delayedByQuest.get(text(r, "quest_id")) ?? [],
    };
  });
  return { threads, pressure };
}

/**
 * One kept move, written the way the quest screen writes it. Throws on any error; the caller logs it, and a move
 * that fails costs that move, never the turn.
 */
export async function applyQuestMove(
  client: SupabaseClient,
  admin: SupabaseClient,
  ctx: { campaignId: string; agentSessionId: string; today?: DatePoint | null },
  move: QuestMove,
): Promise<void> {
  switch (move.kind) {
    case "route": {
      const { error } = await client.rpc("mark_quest_move", {
        p_campaign_id: ctx.campaignId,
        p_quest_id: move.questId,
        p_thread_id: move.threadId,
        p_kind: "route",
        p_edge_id: move.edgeId,
      });
      if (error) throw error;
      return;
    }
    case "beat": {
      const { error } = await client.rpc("mark_quest_move", {
        p_campaign_id: ctx.campaignId,
        p_quest_id: move.questId,
        p_thread_id: move.threadId,
        p_kind: move.failed ? "failed" : "party_here",
        p_beat_id: move.beatId,
      });
      if (error) throw error;
      return;
    }
    case "objective": {
      const { error } = await client.rpc("assert_quest_objective_status", {
        p_objective_id: move.objectiveId,
        p_status: move.status,
        p_reason: move.reason,
      });
      if (error) throw error;
      return;
    }
    case "clock": {
      const { error } = await client.rpc("tick_quest_clock", {
        p_clock_id: move.clockId,
        p_step: move.step,
        p_reason: move.reason,
      });
      if (error) throw error;
      return;
    }
    case "fire": {
      // A held payoff has no due day: it is performed as of today, which the caller supplies (the same arguments the
      // DM's page sends, `fireHeldConsequence`). A campaign with no date cannot place it, so nothing is fired.
      const today = ctx.today;
      if (today === undefined || today === null) throw new Error("no campaign date to fire a held payoff on");
      const { error } = await client.rpc("perform_quest_consequence", {
        p_event_id: move.eventId,
        p_year: today.year,
        p_month: today.month,
        p_day: today.day,
      });
      if (error) throw error;
      return;
    }
    case "open": {
      // The same function the quest screen calls, as the caller: it checks they are the campaign's DM.
      const { error } = await client.rpc("open_quest_thread", {
        p_campaign_id: ctx.campaignId,
        p_quest_id: move.questId,
        p_beat_id: move.beatId,
        p_label: move.label,
        p_reason: move.reason,
      });
      if (error) throw error;
      return;
    }
    case "pressure": {
      let next: NextPressure = null;
      if (move.mode === "run") next = { clockId: move.clockId, made: false };
      if (move.mode === "start") {
        const made = await client.from("quest_clocks")
          .insert({ campaign_id: ctx.campaignId, quest_id: move.questId, label: move.label, segments: move.segments })
          .select("id")
          .single();
        if (made.error) throw made.error;
        next = { clockId: text(made.data as Row, "id"), made: true };
      }
      // Points the conversation at it, and deletes the clock it ran against before when the table made that one.
      await setPressureClock(admin, ctx, next);
      return;
    }
  }
}
