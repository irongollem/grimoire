import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

const removed: { bucket: string; paths: string[] }[] = [];
let removeError: Error | null = null;
const invoked: { fn: string; body: unknown }[] = [];
let invokeError: Error | null = null;

vi.mock("@edge-shared/edgeError.ts", () => ({ edgeErrorMessage: async (e: Error) => e.message }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    functions: {
      invoke: async (fn: string, options: { body: unknown }) => {
        invoked.push({ fn, body: options.body });
        return { data: null, error: invokeError };
      },
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          removed.push({ bucket, paths });
          return { error: removeError };
        },
      }),
    },
    from: (table: string) => fake.client.from(table),
  },
}));

import { campaignImportSourcePaths, deleteCampaignMinis, deleteCampaignVoiceClips, deleteImportSourcePaths } from "./campaignFiles";

beforeEach(() => {
  fake.reset();
  removed.length = 0;
  removeError = null;
  invoked.length = 0;
  invokeError = null;
  fake.seed("campaigns", [{ id: "c1", user_id: "u1", group_portrait_url: "https://cdn/group.webp", demo_source: null }]);
});

describe("campaignImportSourcePaths (#963)", () => {
  it("collects the pages of every import, for the caller in this campaign only", async () => {
    fake.seed("document_imports", [
      { campaign_id: "c1", user_id: "u1", source_paths: ["u1/a.pdf", "u1/b.png"] },
      { campaign_id: "c1", user_id: "u1", source_paths: [] },
      { campaign_id: "c1", user_id: "u1", source_paths: ["u1/c.webp"] },
      { campaign_id: "c1", user_id: "player", source_paths: ["player/x.pdf"] },
      { campaign_id: "other", user_id: "u1", source_paths: ["u1/elsewhere.pdf"] },
    ]);
    expect(await campaignImportSourcePaths("c1", "u1")).toEqual(["u1/a.pdf", "u1/b.png", "u1/c.webp"]);
  });

  it("returns nothing for a demo campaign", async () => {
    fake.reset();
    fake.seed("campaigns", [{ id: "c1", user_id: "u1", group_portrait_url: null, demo_source: "sugarwell" }]);
    fake.seed("document_imports", [{ campaign_id: "c1", user_id: "u1", source_paths: ["u1/a.pdf"] }]);
    expect(await campaignImportSourcePaths("c1", "u1")).toEqual([]);
  });

  it("throws when the read fails", async () => {
    fake.failNext("document_imports", { message: "boom" });
    await expect(campaignImportSourcePaths("c1", "u1")).rejects.toThrow("boom");
  });
});

describe("deleteImportSourcePaths (#963)", () => {
  it("removes the paths from the import-documents bucket", async () => {
    await deleteImportSourcePaths(["u1/a.pdf"]);
    expect(removed).toEqual([{ bucket: "import-documents", paths: ["u1/a.pdf"] }]);
  });

  it("does nothing for no paths", async () => {
    await deleteImportSourcePaths([]);
    expect(removed).toEqual([]);
  });

  it("throws a storage error", async () => {
    removeError = new Error("denied");
    await expect(deleteImportSourcePaths(["u1/a.pdf"])).rejects.toThrow("denied");
  });
});

describe("deleteCampaignMinis (#963)", () => {
  it("asks forge-mini to delete the campaign's minis when it has any", async () => {
    fake.seed("minis", [{ id: "m1", campaign_id: "c1" }, { id: "m2", campaign_id: "c1" }]);
    await deleteCampaignMinis("c1");
    expect(invoked).toEqual([{ fn: "forge-mini", body: { action: "delete_campaign", campaign_id: "c1" } }]);
  });

  it("does not call the edge function for a campaign with no minis, whatever other campaigns hold", async () => {
    fake.seed("minis", [{ id: "m9", campaign_id: "c2" }]);
    await deleteCampaignMinis("c1");
    expect(invoked).toEqual([]);
  });

  it("throws when the count fails, before asking anything", async () => {
    fake.failNext("minis", { message: "boom", code: "XX000" });
    await expect(deleteCampaignMinis("c1")).rejects.toThrow("boom");
    expect(invoked).toEqual([]);
  });

  it("throws the edge function's error", async () => {
    fake.seed("minis", [{ id: "m1", campaign_id: "c1" }]);
    invokeError = new Error("storage_cleanup_failed");
    await expect(deleteCampaignMinis("c1")).rejects.toThrow("storage_cleanup_failed");
  });
});

describe("deleteCampaignVoiceClips (#1021)", () => {
  it("asks agent-forget for the campaign's clips when the caller has a sitting in it", async () => {
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c1", user_id: "u1" }]);
    await deleteCampaignVoiceClips("c1", "u1");
    expect(invoked).toEqual([{ fn: "agent-forget", body: { campaignId: "c1", allClips: true } }]);
  });

  // Bug caught: the edge function asked for every campaign ever deleted; or asked on the strength of another
  // account's sitting, whose clips this caller may not remove.
  it("asks nothing for a campaign where the caller has no sitting, whoever else has one", async () => {
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c2", user_id: "u1" }, { id: "s2", campaign_id: "c1", user_id: "u2" }]);
    await deleteCampaignVoiceClips("c1", "u1");
    expect(invoked).toEqual([]);
  });

  // Bug caught: a failure swallowed, so the campaign is deleted and its clips are left behind.
  it("throws the edge function's error, and a failed count", async () => {
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c1", user_id: "u1" }]);
    invokeError = new Error("clips");
    await expect(deleteCampaignVoiceClips("c1", "u1")).rejects.toThrow("clips");
    fake.failNext("agent_sessions", { message: "boom", code: "XX000" });
    await expect(deleteCampaignVoiceClips("c1", "u1")).rejects.toThrow("boom");
  });
});
