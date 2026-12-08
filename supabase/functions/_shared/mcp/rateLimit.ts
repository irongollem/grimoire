// Per-account call limits for the MCP server (8 Dec 2026).
//
// The server had none: every row a Pro account may create is unlimited
// (`quotas` is `{}`), so a script holding a valid token could loop `create`,
// `search` or `get_audio` as fast as it could send them. Each tool spends from
// one of three buckets in `RATE_LIMITS`, sized far above a person working with
// their own AI (a few calls a minute) and well below a loop. A paid tool
// (`voice_coach`) also keeps the credit charge and the `ai_generation` limit of
// the function it calls; this bucket only bounds how often it is asked.

import type { SupabaseClient } from "@supabase/supabase-js";
import { checkRateLimit, type RateLimitKey } from "../rate-limit.ts";

/**
 * The bucket each tool spends from. Keyed by every tool `listTools()` offers,
 * and `rateLimit.test.ts` holds the two equal, so a new tool cannot ship
 * without a limit.
 */
export const MCP_TOOL_BUCKETS: Readonly<Record<string, RateLimitKey>> = {
  whoami: "mcp_read",
  list_campaigns: "mcp_read",
  search: "mcp_read",
  get: "mcp_read",
  list: "mcp_read",
  campaign_overview: "mcp_read",
  soundboard: "mcp_read",
  // Writes, and anything that posts to the table or costs a paid call.
  create: "mcp_write",
  update: "mcp_write",
  roll: "mcp_write",
  voice_coach: "mcp_write",
  // Up to 12 MB of storage bytes sent back inline per call.
  get_image: "mcp_media",
  get_audio: "mcp_media",
};

/**
 * The most messages one HTTP request may carry. The 2025-06-18 protocol drops
 * JSON-RPC batches, but older clients may still send them; uncapped, one
 * request ran every message at once and a single invocation could fan out
 * into thousands of queries. Each `tools/call` in a batch still spends from
 * its own bucket.
 */
export const MAX_BATCH_MESSAGES = 10;

export const RATE_LIMITED_MESSAGE =
  "Grimoire's call limit for this account was reached. Wait a minute, then try again.";

/**
 * True when the caller may run `tool` now (and the call is counted). An
 * unknown tool name spends nothing: the dispatcher refuses it anyway. Fails
 * closed, like every other limit, when the check itself cannot run.
 */
export async function allowMcpToolCall(
  admin: SupabaseClient,
  userId: string,
  tool: string,
): Promise<boolean> {
  const bucket = Object.hasOwn(MCP_TOOL_BUCKETS, tool) ? MCP_TOOL_BUCKETS[tool] : undefined;
  if (!bucket) return true;
  return checkRateLimit(admin, userId, bucket);
}
