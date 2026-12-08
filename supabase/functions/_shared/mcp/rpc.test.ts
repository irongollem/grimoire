import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake, type SupabaseFake } from "../../../../src/test/supabaseFake.ts";
import { listTools, type ToolContext } from "./tools.ts";
import { MAX_BATCH_MESSAGES, MCP_TOOL_BUCKETS, RATE_LIMITED_MESSAGE } from "./rateLimit.ts";
import { dispatchRpcBody } from "./rpc.ts";

// The MCP server's call limits (8 Dec 2026): a Pro account had no ceiling, so a
// script holding a token could loop any tool as fast as it could send.

let fake: SupabaseFake;
/** Which buckets `check_rate_limit` lets through; anything else is over its limit. */
let open: Set<string>;

beforeEach(() => {
  fake = createSupabaseFake();
  open = new Set(["mcp_read", "mcp_write", "mcp_media"]);
  fake.onRpc("check_rate_limit", (args) => open.has(args.p_action as string));
});

const ctx = (): ToolContext => {
  const client = fake.client as unknown as SupabaseClient;
  return { supabase: client, userId: "dm-1", email: undefined, serviceClient: () => client };
};

const call = (name: string, args: Record<string, unknown> = {}) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name, arguments: args },
});

type ToolReply = { result: { isError?: boolean; content: { text: string }[] } };
const refused = (reply: unknown) => {
  const { result } = reply as ToolReply;
  return result.isError === true && result.content[0].text === RATE_LIMITED_MESSAGE;
};

describe("MCP call limits", () => {
  // Bug caught: a new tool added to `listTools()` with no bucket, which would
  // run unlimited because an unknown name spends nothing.
  it("gives every tool the server offers a bucket, and names no tool it does not offer", () => {
    expect(Object.keys(MCP_TOOL_BUCKETS).sort()).toEqual(listTools().map((t) => t.name).sort());
  });

  // Bug caught: the check's answer ignored, or the tool run before it.
  it("runs no tool once the account is over its limit", async () => {
    fake.seed("campaigns", [{ id: "camp-1", name: "Sothery", user_id: "dm-1" }]);

    const allowed = await dispatchRpcBody(call("whoami"), ctx());
    expect(JSON.parse((allowed.payload as ToolReply).result.content[0].text).campaigns_as_dm).toEqual([
      { id: "camp-1", name: "Sothery" },
    ]);

    open.clear();
    const over = await dispatchRpcBody(call("whoami"), ctx());
    expect(refused(over.payload)).toBe(true);
  });

  // Bug caught: a write or a 12 MB media read spending from the generous read
  // bucket, so the tighter limits never apply.
  it.each([
    ["create", false],
    ["get_audio", false],
    ["search", true],
  ])("with only reads left, %s runs: %s", async (tool, runs) => {
    open = new Set(["mcp_read"]);
    const reply = await dispatchRpcBody(call(tool, {}), ctx());
    expect(refused(reply.payload)).toBe(!runs);
  });

  // Bug caught: the cap dropped or off by one. Pings are free, so only the cap can refuse these.
  it.each([
    [MAX_BATCH_MESSAGES, 200],
    [MAX_BATCH_MESSAGES + 1, 400],
  ])("a batch of %i messages answers %i", async (size, status) => {
    const batch = Array.from({ length: size }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));
    expect((await dispatchRpcBody(batch, ctx())).status).toBe(status);
  });

  // Bug caught: an oversized batch half-run before it is refused.
  it("runs nothing from a batch over the cap", async () => {
    const batch = Array.from({ length: MAX_BATCH_MESSAGES + 1 }, () => call("whoami"));
    await dispatchRpcBody(batch, ctx());
    expect(fake.calls.filter((c) => c.target === "check_rate_limit" || c.target === "campaigns")).toEqual([]);
  });
});
