import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake, type SupabaseFake } from "@/test/supabaseFake";
import { loadAiCampaign } from "./aiCampaign";

let fake: SupabaseFake;
const admin = () => fake.client as unknown as SupabaseClient;

const campaign = (over: Record<string, unknown> = {}) => ({ id: "c-1", user_id: "owner", ai_level: "everything", game_system: "dnd5e", ...over });

beforeEach(() => {
  fake = createSupabaseFake();
  fake.seed("campaign_members", [
    { campaign_id: "c-1", user_id: "co-dm", role: "dm" },
    { campaign_id: "c-1", user_id: "player", role: "player" },
  ]);
});

async function refusal(load: Awaited<ReturnType<typeof loadAiCampaign>>) {
  if (load.ok) throw new Error("expected a refusal");
  return { status: load.response.status, error: ((await load.response.json()) as { error: string }).error };
}

describe("loadAiCampaign", () => {
  it("#1234 answers a failed read with 500, not 'Campaign not found'", async () => {
    fake.failNext("campaigns", { message: "timeout" });
    expect(await refusal(await loadAiCampaign(admin(), "c-1", "owner", { call: "generate-npc" }))).toEqual({ status: 500, error: "campaign_read_failed" });
  });

  it("returns the requested columns to the DM", async () => {
    fake.seed("campaigns", [campaign()]);
    const load = await loadAiCampaign<{ id: string; user_id: string; ai_level: string; game_system: string }>(
      admin(), "c-1", "co-dm", { call: "generate-npc", columns: ["game_system"] },
    );
    expect(load.ok && load.campaign.game_system).toBe("dnd5e");
  });

  it("refuses a player, who is a member but not the DM", async () => {
    fake.seed("campaigns", [campaign()]);
    expect(await refusal(await loadAiCampaign(admin(), "c-1", "player", { call: "generate-npc" }))).toEqual({ status: 403, error: "forbidden" });
  });

  it("'member' access admits a player and refuses someone not seated at the campaign", async () => {
    fake.seed("campaigns", [campaign()]);
    expect((await loadAiCampaign(admin(), "c-1", "player", { call: "generate-npc", access: "member" })).ok).toBe(true);
    expect((await loadAiCampaign(admin(), "c-1", "stranger", { call: "generate-npc", access: "member" })).ok).toBe(false);
  });

  it("'member' access checks the seat in this campaign, not any campaign", async () => {
    fake.seed("campaigns", [campaign()]);
    fake.seed("campaign_members", [{ campaign_id: "c-2", user_id: "elsewhere", role: "player" }]);
    expect((await loadAiCampaign(admin(), "c-1", "elsewhere", { call: "generate-npc", access: "member" })).ok).toBe(false);
  });

  it("'owner' access refuses a co-DM", async () => {
    fake.seed("campaigns", [campaign()]);
    expect((await loadAiCampaign(admin(), "c-1", "co-dm", { call: "generate-npc", access: "owner" })).ok).toBe(false);
    expect((await loadAiCampaign(admin(), "c-1", "owner", { call: "generate-npc", access: "owner" })).ok).toBe(true);
  });

  it("hides the campaign from an outsider when asked, so an id cannot be probed", async () => {
    fake.seed("campaigns", [campaign()]);
    expect(await refusal(await loadAiCampaign(admin(), "c-1", "stranger", { call: "generate-npc", hideFromOutsiders: true }))).toEqual({
      status: 404,
      error: "campaign_not_found",
    });
  });

  it("tells an outsider nothing about the AI choice: access is refused first", async () => {
    fake.seed("campaigns", [campaign({ ai_level: "none" })]);
    expect((await refusal(await loadAiCampaign(admin(), "c-1", "stranger", { call: "generate-npc" }))).error).toBe("forbidden");
  });

  // #1449: the calling function's tier in AI_CALLS decides which stop it needs.
  it.each([
    ["generate-npc", null, false],
    ["generate-npc", "search", false],
    ["generate-npc", "everything", true],
    ["import-extract", "none", false],
    ["import-extract", "search", true],
    ["import-extract", null, true],
  ] as const)("lets %s run for a campaign at %s: %s", async (call, level, ok) => {
    fake.seed("campaigns", [campaign({ ai_level: level })]);
    const load = await loadAiCampaign(admin(), "c-1", "owner", { call });
    expect(load.ok).toBe(ok);
    if (!load.ok) expect(await refusal(load)).toEqual({ status: 403, error: "ai_disabled" });
  });

  it("the table switch also needs the owner's grant of the AI table", async () => {
    fake.seed("campaigns", [campaign()]);
    expect((await refusal(await loadAiCampaign(admin(), "c-1", "owner", { call: "agent-recap", table: true }))).error).toBe("ai_disabled");
    fake.seed("feature_access", [{ user_id: "owner", feature: "ai_table" }]);
    expect((await loadAiCampaign(admin(), "c-1", "owner", { call: "agent-recap", table: true })).ok).toBe(true);
  });

  it("loads a No AI campaign for a request that calls no model", async () => {
    fake.seed("campaigns", [campaign({ ai_level: "none" })]);
    expect((await loadAiCampaign(admin(), "c-1", "owner", { call: null })).ok).toBe(true);
  });
});
