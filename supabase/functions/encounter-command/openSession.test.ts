import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createSupabaseFake } from "@/test/supabaseFake";
import { isOpenCampaignSession, sessionDeps } from "./openSession";

const CAMPAIGN = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";

const ask = (row: { campaign_id?: string; started_at?: string | null; ended_at?: string | null }) => {
  const fake = createSupabaseFake();
  fake.seed("campaign_sessions", [{ id: SESSION, campaign_id: CAMPAIGN, started_at: "2026-12-13T19:00:00Z", ended_at: null, ...row }]);
  return isOpenCampaignSession(fake.client as unknown as SupabaseClient, CAMPAIGN, SESSION);
};

describe("isOpenCampaignSession", () => {
  // app convention (#1437): a fight is shared only into the session being played now.
  it.each([
    ["this campaign's open session", {}, true],
    ["another campaign's session", { campaign_id: "33333333-3333-4333-8333-333333333333" }, false],
    ["a planned session nobody started", { started_at: null }, false],
    ["an ended session", { ended_at: "2026-12-13T22:00:00Z" }, false],
  ])("answers for %s", async (_what, row, expected) => {
    expect(await ask(row)).toBe(expected);
  });

  // Bug caught: an id that is no uuid reaching the database, which fails on the cast and turns a 400 into a 500.
  it("says no to an id that is no uuid without asking the database", async () => {
    const admin = { from: () => { throw new Error("asked the database"); } } as unknown as SupabaseClient;
    expect(await isOpenCampaignSession(admin, CAMPAIGN, "sess-1")).toBe(false);
  });

  // Bug caught: a failed read answering "not open", so a passing outage reads as a refused start.
  it("throws when the read fails", async () => {
    const query = {
      select: () => query,
      eq: () => query,
      not: () => query,
      is: () => query,
      maybeSingle: async () => ({ data: null, error: { message: "down" } }),
    };
    const admin = { from: () => query } as unknown as SupabaseClient;
    await expect(isOpenCampaignSession(admin, CAMPAIGN, SESSION)).rejects.toThrow("down");
  });

  // Bug caught: the handler's question bound to another id than the authorised campaign.
  it("asks about the campaign it was bound to", async () => {
    const fake = createSupabaseFake();
    fake.seed("campaign_sessions", [{ id: SESSION, campaign_id: CAMPAIGN, started_at: "2026-12-13T19:00:00Z", ended_at: null }]);
    const deps = sessionDeps(fake.client as unknown as SupabaseClient, CAMPAIGN);
    expect(await deps.isOpenCampaignSession(SESSION)).toBe(true);
  });
});
