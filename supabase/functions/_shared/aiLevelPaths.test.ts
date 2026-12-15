// The campaign's AI choice, path by path (#1449). `aiCalls.test.ts` proves each edge function asks `aiCalls.ts`; it
// cannot see that one function asks on every path that reaches a provider. These drive each path of the four functions
// that gate for themselves, with the provider spied: nothing is sent below the path's stop, and it is sent at it, so
// the refusal is the gate's and not a broken fixture.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseFake } from "../../../src/test/supabaseFake";

type Handler = (req: Request) => Promise<Response>;

const h = await vi.hoisted(async () => {
  const served: ((req: Request) => Promise<Response>)[] = [];
  return {
    served,
    embed: vi.fn(async (texts: string[]) => ({ vectors: texts.map(() => [0.1]), usage: { provider: "openai", input_tokens: 1 } })),
    agentProvider: vi.fn(async () => null),
    // Which of agent-leave's two steps the stubbed `leaveTable` runs.
    leaveStep: { current: "summary" as "summary" | "fold" },
    db: { current: null as unknown },
  };
});

const USER = "u1";

vi.mock("std/http/server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => h.served.push(handler) }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => (h.db.current as ReturnType<typeof createSupabaseFake>).client.from(table),
    rpc: (name: string, args: unknown) => (h.db.current as ReturnType<typeof createSupabaseFake>).client.rpc(name, args as never),
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));
vi.mock("./cors.ts", () => ({ withCors: (handler: unknown) => handler }));
vi.mock("./pipeline/serveUser.ts", () => ({
  serveUser: (handler: (ctx: unknown) => Promise<Response>) => (req: Request) => handler({ req, user: { id: USER } }),
}));
vi.mock("./requireAdmin.ts", () => ({ requireAdmin: async () => ({ id: USER }) }));
vi.mock("./accountGate.ts", () => ({
  isAccountSuspended: async () => false,
  isChildAccount: async () => false,
  generationRefusal: async () => null,
  suspendedResponse: () => new Response("suspended", { status: 403 }),
}));
vi.mock("./platform-keys.ts", () => ({ fetchPlatformKeys: async () => ({ openai: "key" }) }));
vi.mock("./credits.ts", () => ({ recordFreeGeneration: async () => {} }));
vi.mock("./rate-limit.ts", () => ({ checkRateLimit: async () => true }));
vi.mock("./embeddings.ts", async (original) => ({
  ...(await original<object>()),
  resolveEmbeddingProvider: async () => ({ model: "embed-1", embed: h.embed }),
}));
vi.mock("./agent/providerIo.ts", () => ({
  resolveAgentProvider: h.agentProvider,
  loadModelPrice: async () => null,
  loadAgentCalibration: async () => null,
}));
vi.mock("../agent-leave/sittingSummary.ts", () => ({ summariseSitting: async () => null, SITTING_SUMMARY_REASON: "sitting_summary" }));
// The leave itself is `handler.test.ts`'s; here it only reaches for the step under test.
vi.mock("../agent-leave/handler.ts", () => ({
  leaveTable: async ({ deps }: { deps: import("../agent-leave/handler.ts").AgentLeaveDeps }) => {
    const session = { campaign_id: "camp", user_id: USER, model: "m", party_member_id: null } as never;
    if (h.leaveStep.current === "summary") await deps.summariseSitting(session, [] as never, null as never);
    else await deps.foldKept(session, ["n1"]);
    return { ok: true, result: {} };
  },
}));

const handlers: Record<string, Handler> = {};

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "x" } });
  const load = async (name: string, module: () => Promise<unknown>) => {
    await module();
    handlers[name] = h.served[h.served.length - 1];
  };
  await load("embed-content", () => import("../embed-content/index.ts"));
  await load("embed-monsters", () => import("../embed-monsters/index.ts"));
  await load("import-match", () => import("../import-match/index.ts"));
  await load("agent-leave", () => import("../agent-leave/index.ts"));
});

/** One campaign at `level`, with an NPC and a monster of its own that have never been indexed. */
function campaignAt(level: string) {
  const fake = createSupabaseFake();
  fake.seed("campaigns", [{ id: "camp", user_id: USER, ai_level: level, game_system: "dnd5e-2024" }]);
  fake.seed("npcs", [{ id: "n1", user_id: USER, campaign_id: "camp", name: "Mira", tags: [], updated_at: "2026-01-01" }]);
  fake.seed("monsters", [{ id: "m1", user_id: USER, campaign_id: "camp", name: "Doorhog", tags: [], open5e_import: false }]);
  fake.seed("document_imports", [{ id: "imp", user_id: USER, campaign_id: "camp" }]);
  for (const rpc of ["match_import_entity_names", "match_campaign_npcs"]) fake.onRpc(rpc, () => []);
  h.db.current = fake;
}

async function call(name: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await handlers[name](
    new Request("https://edge.test/", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(body) }),
  );
  const json = (await res.json()) as Record<string, unknown>;
  expect(res.status, JSON.stringify(json)).toBe(200);
  return json;
}

beforeEach(() => {
  h.embed.mockClear();
  h.agentProvider.mockClear();
});

describe("a path that sends text to the embedding provider", () => {
  it.each([
    ["embed-content backfill", "embed-content", { mode: "batch", entity: "npc" }],
    ["embed-content one record", "embed-content", { mode: "single", entity: "npc", id: "n1" }],
    ["embed-content several records", "embed-content", { mode: "many", entity: "npc", ids: ["n1"] }],
    ["embed-monsters backfill", "embed-monsters", { mode: "batch", target: "custom" }],
    ["embed-monsters one monster", "embed-monsters", { mode: "single", monster_id: "m1" }],
    ["embed-monsters several monsters", "embed-monsters", { mode: "many", monster_ids: ["m1"] }],
    ["import-match meaning tier", "import-match", { id: "imp", entities: { npcs: [{ ref: "a", name: "Mira", data: {} }] } }],
  ])("%s: sends nothing at No AI, and does at Smart search", async (_path, fn, body) => {
    campaignAt("none");
    await call(fn, body);
    expect(h.embed).not.toHaveBeenCalled();

    campaignAt("search");
    await call(fn, body);
    expect(h.embed).toHaveBeenCalledTimes(1);
  });

  // The audit sends nothing itself; what it reports as missing is what the client then asks to have embedded.
  it.each([
    ["embed-content", "n1"],
    ["embed-monsters", "m1"],
  ])("%s audit: reports nothing to index at No AI, and the record at Smart search", async (fn, id) => {
    const missing = async (level: string) => {
      campaignAt(level);
      const { kinds } = await call(fn, { mode: "audit", campaign_id: "camp" });
      return (kinds as { missing: string[] }[]).flatMap((k) => k.missing);
    };
    expect(await missing("none")).toEqual([]);
    expect(await missing("search")).toContain(id);
  });
});

describe("a model call made while leaving the table", () => {
  it.each(["summary", "fold"] as const)("%s: skipped below Everything", async (step) => {
    h.leaveStep.current = step;
    for (const level of ["none", "search"]) {
      campaignAt(level);
      await call("agent-leave", {});
    }
    expect(h.agentProvider).not.toHaveBeenCalled();

    campaignAt("everything");
    await call("agent-leave", {});
    expect(h.agentProvider).toHaveBeenCalledTimes(1);
  });
});
