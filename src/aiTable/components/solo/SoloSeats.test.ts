import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import type { User } from "@supabase/supabase-js";
import type { Campaign } from "@/types/campaign.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import SoloSeats from "./SoloSeats.vue";

const member = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, campaign_id: "c1", name, ai_speaks: false, is_dm_managed: false, owner_user_id: null, sort_order: 0, ...over,
});

async function mountSeats(playedId: string | null) {
  setActivePinia(createPinia());
  useAuthStore().user = { id: "u1" } as User;
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = { id: "c1", user_id: "u1", name: "Sugarwell", ai_enabled: true } as Campaign;
  const wrapper = mount(SoloSeats, {
    props: { playedId },
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] },
  });
  await vi.waitFor(() => expect(wrapper.findAll('[data-testid="table-seat"]').length).toBeGreaterThan(0));
  await flushPromises();
  return wrapper;
}

const seatRow = (w: Awaited<ReturnType<typeof mountSeats>>, name: string) => w.findAll('[data-testid="table-seat"]').find((r) => r.text().includes(name))!;
const pick = (row: ReturnType<typeof seatRow>, label: string) => row.findAll("button").find((b) => b.text() === label)!;

beforeEach(() => {
  fake.reset();
  fake.seed("party_members", [member("m1", "Inkling"), member("m2", "Glint", { sort_order: 1 }), member("m3", "Brae", { sort_order: 2, owner_user_id: "p9" })]);
});

describe("SoloSeats", () => {
  // Bug caught: the character being played also offered a seat, so the player could send themselves away.
  it("offers a seat to everyone but the character played", async () => {
    const w = await mountSeats("m1");
    expect(w.findAll('[data-testid="table-seat"]').map((r) => r.text().slice(0, 5))).toEqual(expect.arrayContaining(["GGlin", "BBrae"]));
    expect(w.text()).not.toContain("Inkling");
  });

  // Bug caught: Speaking offered for a character whose player has not allowed the AI to speak for them.
  it("disables Speaking where the player has not allowed it, and says why", async () => {
    const w = await mountSeats("m1");
    expect(pick(seatRow(w, "Brae"), "Speaking").attributes("disabled")).toBeDefined();
    expect(seatRow(w, "Brae").text()).toContain("has not allowed the AI to speak");
    expect(pick(seatRow(w, "Glint"), "Speaking").attributes("disabled")).toBeUndefined();
  });

  // Bug caught: the choice shown but never kept for the first turn, so the sitting began with everyone defaulted.
  it("writes the choice to the table store, per campaign", async () => {
    const w = await mountSeats("m1");
    await pick(seatRow(w, "Glint"), "Away").trigger("click");
    expect(useTableUiStore().seatsFor("c1").m2).toBe("absent");
    expect(pick(seatRow(w, "Glint"), "Away").attributes("aria-pressed")).toBe("true");
  });

  // Bug caught: every sitting starting from the default instead of how the last one was seated.
  it("starts from the seats of this account's newest sitting, and from the default for the rest", async () => {
    fake.seed("agent_sessions", [{ id: "s1", user_id: "u1", campaign_id: "c1", party_member_id: "m1", scene_location_id: null, credits_spent: 0, left_at: null, created_at: "2026-11-10T10:00:00Z", updated_at: "2026-11-10T10:00:00Z" }]);
    fake.seed("agent_session_seats", [{ session_id: "s1", party_member_id: "m2", user_id: "u1", presence: "absent" }]);
    await mountSeats("m1");
    await vi.waitFor(() => expect(useTableUiStore().seatsFor("c1")).toEqual({ m1: "speaking", m2: "absent", m3: "present" }));
  });
});
