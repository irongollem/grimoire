/**
 * Per-user, per-action rate limiting (issue #466). Thin wrapper over the
 * check_rate_limit() RPC, which atomically counts a user's events in the
 * trailing window and records the new one. Returns true when the request is
 * allowed (and recorded), false when the limit is hit.
 *
 * Fail closed on infrastructure error. These gates protect paid vendor calls
 * and an issue-writing token; temporarily rejecting a request is safer than
 * silently removing the only burst bound when the database is unhealthy.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

// Shared budgets. AI generation is bucketed across all generators so the total
// paid-call burst is bounded; the bug reporter has its own daily cap.
export const RATE_LIMITS = {
  ai_generation: { action: "ai_generation", limit: 30, windowSeconds: 60 },
  // One message to the AI table (#1205). A turn is several model calls, so a DM gets fewer of these than of a single
  // generation; 20 a minute is far above anyone typing replies to a story.
  agent_turn:    { action: "agent_turn",    limit: 20, windowSeconds: 60 },
  ask_turn:      { action: "ask_turn",      limit: 20, windowSeconds: 60 },
  // One spoken line voiced at the AI table (#1021). A turn shows up to a handful of lines and each is a paid call to
  // a speech service, so this is its own bucket: far above a story being played, well below a loop.
  table_voice:   { action: "table_voice",   limit: 60, windowSeconds: 60 },
  // Reading a note aloud (#1234). `make` voices a whole note through a paid speech service and `estimate` runs an
  // unmetered moderation call, and neither had a bound. A DM reads a handful of notes a session; this stops a loop.
  note_reading:  { action: "note_reading",  limit: 20, windowSeconds: 60 },
  // A voice's sample on the Voices page or an NPC sheet (#1272). The first listen of a slot speaks its preview line
  // once through a paid speech service and keeps it; every later one reads the kept file. Its own bucket, so a DM
  // trying voices never eats the table's speech allowance.
  voice_sample:  { action: "voice_sample",  limit: 30, windowSeconds: 60 },
  // A chat line a played character might answer or speak up about (#1021 row 26): one unit a line, spent before
  // moderation and the platform-paid judge run, whether or not anyone answers. Its own bucket, so a chatty table
  // never eats the allowance its other AI work draws on (#1271 review); 30 a minute is far above people talking.
  chat_line:     { action: "chat_line",     limit: 30, windowSeconds: 60 },
  bug_report:    { action: "bug_report",    limit: 15, windowSeconds: 86_400 },
  // One event per notify invocation (which may email a whole party). Bounds a
  // compromised or misbehaving DM account to 30 email bursts an hour.
  email_notify:  { action: "email_notify",  limit: 30, windowSeconds: 3_600 },
  // GDPR export (#632). Reads every table in the database for one account, so
  // it is the app's most expensive single read — and on a stolen session it is
  // the fastest route to a whole account in one file. Deliberately generous
  // enough that a real person never notices (a retry, a second thought, a
  // re-download) and tight enough that it cannot be used as a bulk-read loop.
  // A denied request costs the subject a wait, never the right: Art. 12(3)
  // allows a month, and this resets in an hour.
  data_export:   { action: "data_export",   limit: 5,  windowSeconds: 3_600 },
  /**
   * Embedding (#841 follow-up). Deliberately its own bucket rather than a
   * share of `ai_generation`: embed-on-write fires on every entity save, so
   * spending the generation budget here would exhaust a DM's quota on
   * something they never asked for and never see — the reason embed-content
   * and embed-monsters previously carried *no* limit at all.
   *
   * Those functions justified having none by pointing at the per-entity quota
   * "that already caps how many monsters a user can create". That is true on
   * free (10 NPCs, 10 locations, 3 monsters) and false on Pro, whose `quotas`
   * is `{}` — so a Pro account editing in a loop had no ceiling whatsoever.
   *
   * The money at risk was never the point: `text-embedding-3-small` is $0.02
   * per 1M tokens, production's entire 2,891-entity corpus cost under one euro
   * cent, and a joker would need ~3.3M embeds to spend €10 of ours. What this
   * bounds is a runaway loop — a broken client, a script — and it replaces
   * "unbounded" with a number.
   *
   * 2,000 a day is far above any real use: the largest single campaign here
   * has ~200 unindexed rows, and a heavy prep day saves a few dozen entities.
   * A corpus bigger than 2,000 finishes the next day, which the client says
   * out loud rather than reporting as failure.
   */
  entity_embedding: { action: "entity_embedding", limit: 2_000, windowSeconds: 86_400 },
  /**
   * A young player asking a parent to approve their account (#919). That
   * endpoint sends an email to an address the caller types, before any
   * account may exist, so it is bounded three ways: per address (keyed by a
   * hash of it, so the log never holds the address), per signed-in caller,
   * and one app-wide bucket for anonymous callers, which is what bounds how
   * many *different* addresses can be mailed. A real family needs one or two.
   */
  parental_consent_address:   { action: "parental_consent_address",   limit: 3,  windowSeconds: 86_400 },
  parental_consent_caller:    { action: "parental_consent_caller",    limit: 3,  windowSeconds: 86_400 },
  parental_consent_anonymous: { action: "parental_consent_anonymous", limit: 60, windowSeconds: 3_600 },
  /**
   * Join-request emails (#927). notify-join-request mails the parents a join
   * involving a young player needs approval from. Bounded per caller (the
   * joiner, who can re-ask endlessly) and per approving parent (so one
   * parent's inbox cannot be flooded from many accounts). The copy is fixed
   * and carries nothing user-controlled, so this only bounds volume.
   */
  join_request_caller: { action: "join_request_caller", limit: 10, windowSeconds: 86_400 },
  join_request_parent: { action: "join_request_parent", limit: 10, windowSeconds: 86_400 },
  /**
   * Real PDF export (#565). Every export is a browser session billed to our
   * Cloudflare account, so it needs a ceiling. Generous for a DM who re-exports
   * a book while tuning it, tight enough that a stolen session cannot loop it.
   */
  pdf_render: { action: "pdf_render", limit: 30, windowSeconds: 3_600 },
  /**
   * Campaign-wide semantic search (#599). One search is one query embedding,
   * and the client debounces a DM's typing to one request per pause, so a
   * person never comes near this; it bounds a runaway loop, not a human.
   * Checked before the embed so a limited caller costs us nothing. A limited
   * search answers 200 `unavailable: "rate_limited"` and the client falls back
   * to keyword search.
   */
  campaign_search: { action: "campaign_search", limit: 600, windowSeconds: 3_600 },
  /**
   * The MCP server's tools (8 Dec 2026, `_shared/mcp/rateLimit.ts` maps each
   * tool to one). A person working through their own AI makes a few calls a
   * minute; these bound a script holding a token, which on Pro otherwise had
   * no ceiling at all. Media is its own, tighter bucket because one
   * `get_audio` can send 12 MB of storage bytes back.
   */
  mcp_read:  { action: "mcp_read",  limit: 120, windowSeconds: 60 },
  mcp_write: { action: "mcp_write", limit: 30,  windowSeconds: 60 },
  mcp_media: { action: "mcp_media", limit: 20,  windowSeconds: 60 },
} as const;

export type RateLimitKey = keyof typeof RATE_LIMITS;

export async function checkRateLimit(
  admin: SupabaseClient,
  userId: string,
  key: RateLimitKey,
  /** Units this call spends. A batch spends one per item and is refused whole if it does not fit (migration 20261005075217). */
  cost = 1,
): Promise<boolean> {
  const { action, limit, windowSeconds } = RATE_LIMITS[key];
  const { data, error } = await admin.rpc("check_rate_limit", {
    p_user_id: userId,
    p_action: action,
    p_limit: limit,
    p_window_seconds: windowSeconds,
    p_cost: cost,
  });
  if (error) {
    console.error(`check_rate_limit(${action}) failed — rejecting request:`, error);
    return false;
  }
  return data === true;
}
