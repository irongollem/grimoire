// Grimoire MCP server — "traverse and edit your campaign from your own AI".
//
// A thin OAuth 2.1 *resource server*: Supabase Auth's OAuth 2.1 Server is the
// authorization server (it hosts /authorize, /token, JWKS, discovery and DCR).
// This function only:
//   1. publishes Protected Resource Metadata + answers unauthenticated calls with
//      401 + WWW-Authenticate so MCP clients can discover where to log in;
//   2. validates the Supabase-issued OAuth JWT and runs the tools through an
//      RLS-scoped client (so existing RLS policies enforce tenancy on reads and
//      writes alike). The one exception is the `roll` tool's stamped insert (#1204).
//
// Gateway JWT verification is OFF (`[functions.mcp] verify_jwt = false` in
// config.toml) because we must serve the public discovery document and emit our
// own 401/WWW-Authenticate; the function validates the token itself.

import { withErrorReporting } from "../_shared/observability/report.ts";
import { createClient } from "@supabase/supabase-js";
import type { ToolContext } from "../_shared/mcp/tools.ts";
import { dispatchRpcBody, rpcError } from "../_shared/mcp/rpc.ts";
import { isChildAccount } from "../_shared/accountGate.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, mcp-protocol-version, mcp-session-id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, mcp-session-id",
};

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

// ── OAuth discovery ───────────────────────────────────────────────────────────
// The canonical resource identifier is the PUBLIC function URL. We must NOT derive
// it from `req.url`: inside a Supabase edge function that is the internal request
// (plain `http`, with the `/functions/v1` prefix stripped), so it would advertise
// e.g. `http://<ref>.supabase.co/mcp` — which fails the client's RFC 9728 check
// that the PRM `resource` matches the URL it actually connected to. Build it from
// the project URL env instead.
const RESOURCE_URL = `${SUPABASE_URL}/functions/v1/mcp`;
const PRM_URL = `${RESOURCE_URL}/.well-known/oauth-protected-resource`;

function protectedResourceMetadata() {
  return {
    resource: RESOURCE_URL,
    authorization_servers: [`${SUPABASE_URL}/auth/v1`],
    scopes_supported: ["openid", "email", "profile"],
    bearer_methods_supported: ["header"],
  };
}

function unauthorized(detail: string): Response {
  return new Response(JSON.stringify({ error: "unauthorized", error_description: detail }), {
    status: 401,
    headers: {
      ...jsonHeaders,
      "WWW-Authenticate": `Bearer realm="grimoire", resource_metadata="${PRM_URL}"`,
    },
  });
}

// ── HTTP entry ────────────────────────────────────────────────────────────────
Deno.serve(withErrorReporting(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);

  // Public discovery document (no auth).
  if (req.method === "GET" && url.pathname.endsWith("/.well-known/oauth-protected-resource")) {
    return new Response(JSON.stringify(protectedResourceMetadata()), { headers: jsonHeaders });
  }

  // Stateless server: no server-initiated SSE stream on GET.
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
  }

  // ── Authenticate: validate the Supabase-issued OAuth JWT ──────────────────────
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.toLowerCase().startsWith("bearer ")) {
    return unauthorized("Missing bearer token.");
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return unauthorized("Invalid or expired token.");

  // A child account (#919) never reaches this server: an external AI client
  // reading and editing a child's campaign is exactly what the parent's
  // consent does not cover. Uses the RLS-scoped `supabase` client above
  // (never a service-role client — see the file header) rather than a
  // separate admin client: `child_accounts`' select policy already lets a
  // caller see their own row, which is all this needs. Fails CLOSED: a
  // lookup error refuses the tool call rather than risk exposing one.
  try {
    if (await isChildAccount(supabase, user.id)) {
      return new Response(JSON.stringify({ error: "child_account" }), { status: 403, headers: jsonHeaders });
    }
  } catch (e) {
    console.error("mcp: child-account check failed:", e);
    return new Response(JSON.stringify({ error: "account_check_failed" }), { status: 500, headers: jsonHeaders });
  }

  // The only service-role client in this server, made on first use. It does two
  // things a caller's RLS client cannot: count each tool call against the
  // account's call limit (`check_rate_limit` is granted to service_role only),
  // and write the `roll` tool's `server_rolled` stamp (migration 20261119121044).
  // Identity and membership are still derived from the caller's JWT above.
  let service: ReturnType<typeof createClient> | undefined;
  const serviceClient = () => {
    service ??= createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return service;
  };

  const ctx: ToolContext = { supabase, userId: user.id, email: user.email, serviceClient };

  // ── Parse + dispatch JSON-RPC ───────────────────────────────────────────────
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify(rpcError(null, -32700, "Parse error")), { status: 400, headers: jsonHeaders });
  }

  const { status, payload } = await dispatchRpcBody(body, ctx);
  return new Response(payload === null ? null : JSON.stringify(payload), { status, headers: jsonHeaders });
}));
