import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent } from "vue";
import { VueQueryPlugin, QueryClient } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "me" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import {
  useAllCampaignSessions,
  useCampaignSessions,
  useDeleteCampaignSession,
  useMarkSessionPlayed,
  useScheduleSession,
  useSessionPlans,
} from "./useCampaignSessions";

function run<T>(hook: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = hook(); return () => null; } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

const base = { campaign_id: "c1", user_id: "me", number: null, title: null, played_on: null, started_at: null, ended_at: null, created_at: "2026-01-01T00:00:00Z" };
const PLAYED = { ...base, id: "played", played_on: "2026-11-01" };
const RUNNING = { ...base, id: "running", started_at: "2026-12-10T19:00:00Z" };
const LATER = { ...base, id: "later", schedule_status: "confirmed", scheduled_on: "2026-12-20" };
const SOONER = { ...base, id: "sooner", schedule_status: "proposed", scheduled_on: "2026-12-12" };

beforeEach(() => {
  fake.reset();
  fake.seed("campaign_sessions", [PLAYED, LATER, RUNNING, SOONER]);
});

describe("the session rows", () => {
  // Bug: a planned evening appeared in the note picker, the chronicle and the "last time" logic as if it had happened.
  it("useCampaignSessions keeps meaning the evenings that happened", async () => {
    const q = run(useCampaignSessions);
    await flushPromises();
    expect(q.data.value?.map((r) => r.id).sort()).toEqual(["played", "running"]);
  });

  it("useAllCampaignSessions returns every row", async () => {
    const q = run(useAllCampaignSessions);
    await flushPromises();
    expect(q.data.value?.map((r) => r.id).sort()).toEqual(["later", "played", "running", "sooner"]);
  });

  it("useSessionPlans returns the planned rows, soonest first", async () => {
    const q = run(useSessionPlans);
    await flushPromises();
    expect(q.data.value?.map((r) => r.id)).toEqual(["sooner", "later"]);
  });

  it("all three hooks share one fetch", async () => {
    run(() => [useCampaignSessions(), useAllCampaignSessions(), useSessionPlans()]);
    await flushPromises();
    expect(fake.calls.filter((c) => c.target === "campaign_sessions")).toHaveLength(1);
  });
});

describe("useScheduleSession", () => {
  it("inserts a planned row into the active campaign, not started", async () => {
    await run(useScheduleSession).mutateAsync({ title: "The Heist", scheduled_on: "2026-12-30", schedule_status: "proposed", scheduled_time: "19:00" });
    expect(fake.rows("campaign_sessions").find((r) => r.title === "The Heist")).toMatchObject({
      campaign_id: "c1", schedule_status: "proposed", scheduled_on: "2026-12-30",
    });
    expect(fake.rows("campaign_sessions").find((r) => r.title === "The Heist")).not.toHaveProperty("started_at");
  });
});

describe("useMarkSessionPlayed", () => {
  // Bug: "We played it" stamped today, so an evening played on Saturday and noticed on Monday was logged as Monday.
  it("logs the session on the day it was planned for", async () => {
    await run(useMarkSessionPlayed).mutateAsync({ id: "sooner", scheduled_on: "2026-12-12" });
    expect(fake.rows("campaign_sessions").find((r) => r.id === "sooner")).toMatchObject({ played_on: "2026-12-12" });
  });

  it("refuses a session that has no plan to take a day from", async () => {
    await expect(run(useMarkSessionPlayed).mutateAsync({ id: "played", scheduled_on: null })).rejects.toThrow();
  });
});

describe("useDeleteCampaignSession", () => {
  it("removes the row", async () => {
    await run(useDeleteCampaignSession).mutateAsync("later");
    expect(fake.rows("campaign_sessions").map((r) => r.id)).not.toContain("later");
  });

  // Bug (#1437 review): a delete RLS refused came back as success with no row gone, so a cancel looked done.
  it("fails when nothing was deleted", async () => {
    await expect(run(useDeleteCampaignSession).mutateAsync("someone-elses")).rejects.toThrow(/could not be removed/);
  });
});
