import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h, ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { User } from "@supabase/supabase-js";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { partyAtTable, useTableSeats } from "./useTableSeats";
import type { PartyMember } from "@/types/party.types";

function mountWith<T>(setup: () => T): T {
  let out!: T;
  const app = createApp(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
  );
  app.use(VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
  app.mount(document.createElement("div"));
  return out;
}

const member = (id: string): PartyMember => ({ id, name: id }) as PartyMember;

describe("partyAtTable", () => {
  const party = [member("me"), member("a"), member("b"), member("c")];

  // Bug caught: the played character listed twice (as themself and as company), or an absent member still shown.
  it("leaves out the played character and whoever is absent", () => {
    const seats = new Map<string, "absent" | "present" | "speaking">([["a", "absent"], ["b", "speaking"]]);
    expect(partyAtTable(party, "me", seats).map((m) => m.id)).toEqual(["b", "c"]);
  });

  // Bug caught: a sitting from before seats (no rows) showing an empty table.
  it("counts a member with no seat row as present", () => {
    expect(partyAtTable(party, "me", new Map()).map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});

describe("useTableSeats", () => {
  beforeEach(() => {
    fake.reset();
    setActivePinia(createPinia());
    useAuthStore().user = { id: "u1" } as User;
    useCampaignStore().activeCampaignId = "c1";
    fake.seed("party_members", [
      { id: "me", campaign_id: "c1", name: "me", sort_order: 0 },
      { id: "a", campaign_id: "c1", name: "a", sort_order: 1 },
      { id: "b", campaign_id: "c1", name: "b", sort_order: 2 },
    ]);
  });

  // Bug caught: a read that leans on RLS alone, so another account's seat for the same sitting hides a member here.
  it("reads only my seats of the sitting, and hides the member I sent away", async () => {
    fake.seed("agent_session_seats", [
      { session_id: "s1", party_member_id: "a", user_id: "u1", presence: "absent" },
      { session_id: "s1", party_member_id: "b", user_id: "u2", presence: "absent" },
      { session_id: "s2", party_member_id: "b", user_id: "u1", presence: "absent" },
    ]);
    const r = mountWith(() => useTableSeats(() => "s1", () => "me"));
    await vi.waitFor(() => expect(r.seats.data.value).toBeDefined());
    await vi.waitFor(() => expect(r.present.value.map((m) => m.id)).toEqual(["b"]));
  });

  // Bug caught: a read of the sentinel "new" as a sitting id (an invalid uuid query), and a stale empty answer kept
  // when the real id arrives.
  it("reads nothing for a new sitting, then reads once the real id arrives", async () => {
    fake.seed("agent_session_seats", [{ session_id: "s1", party_member_id: "a", user_id: "u1", presence: "absent" }]);
    const id = ref<string | null>("new");
    const r = mountWith(() => useTableSeats(id, () => "me"));
    await vi.waitFor(() => expect(r.present.value.map((m) => m.id)).toEqual(["a", "b"]));
    expect(r.seats.fetchStatus.value).toBe("idle");
    id.value = "s1";
    await vi.waitFor(() => expect(r.present.value.map((m) => m.id)).toEqual(["b"]));
  });

  // Bug caught: a failed read dropped to "nobody is absent" instead of reaching the query's error state.
  it("surfaces a failed read as an error", async () => {
    fake.failNext("agent_session_seats", { message: "boom" });
    const r = mountWith(() => useTableSeats(() => "s1", () => "me"));
    await vi.waitFor(() => expect(r.seats.isError.value).toBe(true));
  });
});
