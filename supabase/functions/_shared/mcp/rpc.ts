// The MCP server's JSON-RPC layer: one message, or a small batch, in; the reply
// and its HTTP status out. Kept apart from `mcp/index.ts` (which only serves
// discovery and authenticates) so the call limits it enforces can be tested.

import { callTool, isMcpContentResult, listTools } from "./tools.ts";
import type { ToolContext } from "./tools.ts";
import { allowMcpToolCall, MAX_BATCH_MESSAGES, RATE_LIMITED_MESSAGE } from "./rateLimit.ts";

const SERVER_INFO = { name: "grimoire", version: "0.1.0" };
const DEFAULT_PROTOCOL = "2025-06-18";

export function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
export function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function handleRpc(message: Record<string, unknown>, ctx: ToolContext): Promise<unknown | null> {
  const { id, method, params } = message as { id?: unknown; method?: string; params?: Record<string, unknown> };

  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: (params?.protocolVersion as string) ?? DEFAULT_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      });

    // Notifications carry no id and expect no response.
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;

    case "ping":
      return rpcResult(id, {});

    case "tools/list":
      return rpcResult(id, { tools: listTools() });

    case "tools/call": {
      const name = params?.name as string;
      const args = (params?.arguments as Record<string, unknown>) ?? {};
      // Every call spends from its tool's bucket first (`rateLimit.ts`). Refused
      // in-band, like any tool failure, so the caller's AI can relay it.
      if (!(await allowMcpToolCall(ctx.serviceClient(), ctx.userId, name))) {
        return rpcResult(id, { content: [{ type: "text", text: RATE_LIMITED_MESSAGE }], isError: true });
      }
      try {
        const data = await callTool(ctx, name, args);
        // Most tools return plain data → one text block. `get_image` returns
        // pre-built MCP content (an image block + the URL) — pass it through.
        const content = isMcpContentResult(data)
          ? data._mcpContent
          : [{ type: "text", text: JSON.stringify(data, null, 2) }];
        return rpcResult(id, { content });
      } catch (e) {
        // Tool-level failures are reported in-band per MCP (isError), not as RPC errors.
        return rpcResult(id, {
          content: [{ type: "text", text: e instanceof Error ? e.message : "Tool failed." }],
          isError: true,
        });
      }
    }

    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

export interface RpcReply {
  status: number;
  /** The JSON body, or null for a reply with none (a notification → 202). */
  payload: unknown;
}

/** Answer a parsed request body: a single message, or a batch of at most `MAX_BATCH_MESSAGES`. */
export async function dispatchRpcBody(body: unknown, ctx: ToolContext): Promise<RpcReply> {
  if (Array.isArray(body)) {
    // Uncapped, one request fanned out into as many queries as it carried.
    if (body.length > MAX_BATCH_MESSAGES) {
      return { status: 400, payload: rpcError(null, -32600, `A batch may carry at most ${MAX_BATCH_MESSAGES} messages.`) };
    }
    const responses = (await Promise.all(body.map((m) => handleRpc(m as Record<string, unknown>, ctx)))).filter(
      (r) => r !== null,
    );
    return responses.length ? { status: 200, payload: responses } : { status: 202, payload: null };
  }

  const response = await handleRpc(body as Record<string, unknown>, ctx);
  return response === null ? { status: 202, payload: null } : { status: 200, payload: response };
}
