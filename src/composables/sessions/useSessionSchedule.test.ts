import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { VueQueryPlugin, QueryClient } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "me" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import { flushPromises } from "@vue/test-utils";
import type { SessionCadence } from "@/types/scheduling.types";
import { useSaveCadence, useSessionAbsences, useSetAbsence, useSetEveningSkipped, useUpsertAvailability } from "./useSessionSchedule";

function run<T>(hook: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = hook(); return () => null; } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

beforeEach(() => fake.reset());

describe("useSetAbsence (#1213)", () => {
  beforeEach(() => {
    fake.seed("session_absences", [
      { id: "a1", campaign_id: "c1", user_id: "me", absent_on: "2026-11-19" },
      // Another player out the same evening, and me out another evening.
      { id: "a2", campaign_id: "c1", user_id: "other", absent_on: "2026-11-19" },
      { id: "a3", campaign_id: "c1", user_id: "me", absent_on: "2026-11-26" },
    ]);
  });

  it("taking back my absence removes only my row for that evening, not another player's", async () => {
    await run(useSetAbsence).mutateAsync({ campaignId: "c1", date: "2026-11-19", absent: false });
    expect(fake.rows("session_absences").map((r) => r.id)).toEqual(["a2", "a3"]);
  });
});

describe("useSaveCadence", () => {
  it("edits an existing cadence without restamping its author (a co-DM saving the owner's rhythm)", async () => {
    fake.seed("session_cadences", [{ id: "k1", campaign_id: "c1", user_id: "owner", weekday: 4 }]);
    await run(useSaveCadence).mutateAsync({
      campaignId: "c1",
      existingId: "k1",
      input: {
        repeat: "weekly",
        every_weeks: 1,
        weekday: 5,
        week_of_month: null,
        start_time: "19:30",
        duration_minutes: 240,
        title: "Session",
        starts_on: "2026-11-16",
        ends_on: null,
      },
    });
    expect(fake.rows("session_cadences")).toEqual([expect.objectContaining({ id: "k1", user_id: "owner", weekday: 5 })]);
  });
});

describe("useSessionAbsences", () => {
  const ABSENT = { id: "a1", campaign_id: "c1", user_id: "me", absent_on: "2026-11-19" };

  // Bug: every dashboard and Hearth load read session_absences, though a campaign with no regular evening has none to read.
  it("does not read absences while the campaign has no cadence", async () => {
    fake.seed("session_absences", [ABSENT]);
    const absences = run(useSessionAbsences);
    await flushPromises();
    expect(fake.calls.filter((c) => c.target === "session_absences")).toEqual([]);
    expect(absences.data.value).toBeUndefined();
  });

  it("reads them once the campaign has a cadence", async () => {
    fake.seed("session_cadences", [{ id: "k1", campaign_id: "c1", user_id: "owner", weekday: 4 }]);
    fake.seed("session_absences", [ABSENT]);
    const absences = run(useSessionAbsences);
    await flushPromises();
    await flushPromises();
    expect(absences.data.value).toEqual([ABSENT]);
  });
});

describe("useSetEveningSkipped", () => {
  const cadence = (skipped_dates: string[]) => ({ id: "k1", campaign_id: "c1", user_id: "owner", skipped_dates }) as SessionCadence;

  it("cancelling an evening adds its date, keeping the others in order", async () => {
    fake.seed("session_cadences", [{ id: "k1", campaign_id: "c1", user_id: "owner", skipped_dates: ["2026-12-17"] }]);
    await run(useSetEveningSkipped).mutateAsync({ cadence: cadence(["2026-12-17"]), date: "2026-12-10", skipped: true });
    expect(fake.rows("session_cadences")[0].skipped_dates).toEqual(["2026-12-10", "2026-12-17"]);
  });

  // Bug: Restore removed every skipped date, or none, instead of the one asked for.
  it("restoring an evening removes only its date", async () => {
    fake.seed("session_cadences", [{ id: "k1", campaign_id: "c1", user_id: "owner", skipped_dates: ["2026-12-10", "2026-12-17"] }]);
    await run(useSetEveningSkipped).mutateAsync({ cadence: cadence(["2026-12-10", "2026-12-17"]), date: "2026-12-10", skipped: false });
    expect(fake.rows("session_cadences")[0].skipped_dates).toEqual(["2026-12-17"]);
  });

  it("cancelling the same evening twice does not list it twice", async () => {
    fake.seed("session_cadences", [{ id: "k1", campaign_id: "c1", user_id: "owner", skipped_dates: ["2026-12-10"] }]);
    await run(useSetEveningSkipped).mutateAsync({ cadence: cadence(["2026-12-10"]), date: "2026-12-10", skipped: true });
    expect(fake.rows("session_cadences")[0].skipped_dates).toEqual(["2026-12-10"]);
  });
});

describe("useUpsertAvailability", () => {
  // Bug: an answer keyed on the wrong column made a second answer a second row instead of a change of mind.
  it("a player changing their answer replaces it for that session only", async () => {
    fake.seed("session_availability", [
      { id: "v1", campaign_id: "c1", session_id: "s1", user_id: "me", available: true },
      { id: "v2", campaign_id: "c1", session_id: "s2", user_id: "me", available: true },
    ]);
    await run(useUpsertAvailability).mutateAsync({ session_id: "s1", campaign_id: "c1", available: false });
    expect(fake.rows("session_availability").map((r) => [r.session_id, r.available])).toEqual([["s1", false], ["s2", true]]);
  });
});
