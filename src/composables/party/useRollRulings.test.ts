// @vitest-environment jsdom
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: true }) }));

import { useGrantRollRuling } from "./useRollRulings";

function setup() {
  let result!: ReturnType<typeof useGrantRollRuling>;
  mount(defineComponent({ setup() { result = useGrantRollRuling(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return result;
}

describe("useGrantRollRuling", () => {
  beforeEach(() => fake.reset());

  // Bug caught: a blank or padded reason stored as typed, or the mode/until swapped on the way to the RPC.
  it("sends the mode, the clock and the trimmed reason; a blank reason is null", async () => {
    fake.onRpc("grant_roll_ruling", () => ({}));
    const grant = setup();
    await grant.mutateAsync({ memberId: "m1", mode: "advantage", until: "next_roll", reason: "  High ground  " });
    await grant.mutateAsync({ memberId: "m1", mode: "disadvantage", until: "dismissed", reason: "   " });
    const sent = fake.calls.filter((c) => c.target === "grant_roll_ruling").map((c) => c.payload);
    expect(sent).toEqual([
      { p_member_id: "m1", p_mode: "advantage", p_until: "next_roll", p_reason: "High ground" },
      { p_member_id: "m1", p_mode: "disadvantage", p_until: "dismissed" },
    ]);
  });

  // Bug caught: a refused grant (a non-DM, 42501) swallowed, so the DM thinks it landed.
  it("throws the database's refusal", async () => {
    fake.failNext("grant_roll_ruling", { message: "Not authorized", code: "42501" });
    const grant = setup();
    await expect(grant.mutateAsync({ memberId: "m1", mode: "advantage", until: "next_roll", reason: "" })).rejects.toMatchObject({ code: "42501" });
    await flushPromises();
  });
});
