import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const as = vi.hoisted(() => ({ isDM: true }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "camp-1" }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: as.isDM }) }));
vi.mock("@/composables/party/useActiveParty", async () => {
  const { ref } = await import("vue");
  return { useActiveParty: () => ({ data: ref([{ id: "pm-b" }, { id: "pm-a" }]) }) };
});

const { useNewcomerGaps, useShareWithNewcomer } = await import("./useNewcomerGaps");

function run<T>(setup: () => T): T {
  let out!: T;
  mount(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  return out;
}

const gap = (id: string) => ({ kind: "notes", id, label: `Note ${id}`, parent_kind: null, parent_id: null });

describe("useNewcomerGaps", () => {
  beforeEach(() => {
    fake.reset();
    as.isDM = true;
  });

  // Bug caught: a character with nothing missing still got a row (an empty notice line), or the gaps were
  // attributed to the wrong character.
  it("asks about every character and keeps only the ones with something missing", async () => {
    fake.onRpc("get_newcomer_gaps", (args) => (args.p_party_member_id === "pm-a" ? [gap("n1")] : []));
    const q = run(() => useNewcomerGaps());
    await flushPromises();
    expect(fake.calls.filter((c) => c.target === "get_newcomer_gaps").map((c) => c.payload)).toEqual([
      { p_party_member_id: "pm-a" },
      { p_party_member_id: "pm-b" },
    ]);
    expect([...(q.data.value ?? new Map()).entries()]).toEqual([["pm-a", [gap("n1")]]]);
  });

  // Bug caught: a player's page asked the DM-only function and got 42501 on every load.
  it("does not ask at all for a player", async () => {
    as.isDM = false;
    fake.onRpc("get_newcomer_gaps", () => [gap("n1")]);
    run(() => useNewcomerGaps());
    await flushPromises();
    expect(fake.calls.filter((c) => c.target === "get_newcomer_gaps")).toEqual([]);
  });

  // Bug caught: a refused or failed read became "nothing missing" and the notice silently vanished.
  it("surfaces a failed read as an error, not as no gaps", async () => {
    fake.failNext("get_newcomer_gaps", { message: "boom" });
    const q = run(() => useNewcomerGaps());
    await flushPromises();
    expect(q.isError.value).toBe(true);
    expect(q.error.value?.message).toBe("boom");
  });
});

describe("useShareWithNewcomer", () => {
  beforeEach(() => fake.reset());

  // Bug caught: the share sent the wrong character or lost the kind, so a row of another table was shared by id alone.
  it("sends the character and each row's kind and id, and returns the rows changed", async () => {
    fake.onRpc("share_with_newcomer", () => 2);
    const m = run(() => useShareWithNewcomer());
    const changed = await m.mutateAsync({ partyMemberId: "pm-a", items: [{ kind: "notes", id: "n1" }, { kind: "npcs", id: "p1" }] });
    expect(changed).toBe(2);
    expect(fake.calls.find((c) => c.target === "share_with_newcomer")?.payload).toEqual({
      p_party_member_id: "pm-a",
      p_items: [{ kind: "notes", id: "n1" }, { kind: "npcs", id: "p1" }],
    });
  });

  // Bug caught: a refused share (a player, a stale row) resolved as success and the DM saw a "shared" toast.
  it("rejects when the database refuses", async () => {
    fake.failNext("share_with_newcomer", { message: "nope", code: "42501" });
    const m = run(() => useShareWithNewcomer());
    await expect(m.mutateAsync({ partyMemberId: "pm-a", items: [{ kind: "notes", id: "n1" }] })).rejects.toThrow("nope");
  });
});
