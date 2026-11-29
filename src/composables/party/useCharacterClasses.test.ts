import { defineComponent, h, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "user-1" }) }));

import { useClassRowsByMember } from "@/composables/party/useCharacterClasses";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { useCampaignStore } from "@/stores/campaign";

function run<T>(setup: () => T): T {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let out!: T;
  mount(
    defineComponent({ setup() { out = setup(); return () => h("div"); } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return out;
}

function classRow(over: Record<string, unknown>) {
  return { subclass_name: null, levels: 1, is_primary: true, sort_order: 0, ...over };
}

beforeEach(() => {
  setActivePinia(createPinia());
  fake.reset();
  fake.seed("character_classes", [
    classRow({ id: "1", party_member_id: "m1", class_name: "Fighter", levels: 4 }),
    classRow({ id: "2", party_member_id: "m1", class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1 }),
    classRow({ id: "3", party_member_id: "m2", class_name: "Rogue", levels: 2 }),
    classRow({ id: "4", party_member_id: "other", class_name: "Cleric", levels: 9 }),
  ]);
});

describe("useClassRowsByMember", () => {
  it("groups rows by character, reads only the characters named, and leaves a classless one absent", async () => {
    const { data } = run(() => useClassRowsByMember(["m1", "m2", "classless"]));
    await flushPromises();
    expect(data.value.get("m1")?.map((r) => r.class_name)).toEqual(["Fighter", "Wizard"]);
    expect(data.value.get("m2")?.map((r) => r.class_name)).toEqual(["Rogue"]);
    expect(data.value.has("classless")).toBe(false);
    expect(data.value.has("other")).toBe(false);
  });

  it("sends nothing for no ids (not even a blank one)", async () => {
    run(() => useClassRowsByMember([null, undefined, ""]));
    await flushPromises();
    expect(fake.calls).toEqual([]);
  });

  it("reads a long list in chunks, losing none of the characters", async () => {
    const ids = Array.from({ length: 230 }, (_, i) => `m${String(i).padStart(3, "0")}`);
    fake.seed("character_classes", ids.map((id, i) => classRow({ id: `c${i}`, party_member_id: id, class_name: "Bard" })));
    const { data } = run(() => useClassRowsByMember(ids));
    await flushPromises();
    expect(data.value.size).toBe(230);
    const sizes = fake.calls.filter((c) => c.op === "select").map((c) => (Array.isArray(c.filters[0]?.value) ? c.filters[0].value.length : -1));
    expect(sizes.sort((a, b) => a - b)).toEqual([30, 100, 100]);
  });

  it("reuses one cache entry for the same ids in another order", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mountWith = (ids: string[]) =>
      mount(defineComponent({ setup() { useClassRowsByMember(ids); return () => h("div"); } }), {
        global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
      });
    mountWith(["m1", "m2"]);
    await flushPromises();
    mountWith(["m2", "m1"]);
    await flushPromises();
    expect(fake.calls.filter((c) => c.op === "select")).toHaveLength(1);
  });

  it("surfaces a failed read as an error, not as characters with no class", async () => {
    fake.failNext("character_classes", { message: "boom" });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mount(defineComponent({ setup() { useClassRowsByMember(["m1"]); return () => h("div"); } }), {
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    });
    await flushPromises();
    const state = queryClient.getQueryCache().getAll().find((q) => q.queryKey[1] === "by-members")?.state;
    expect(state?.status).toBe("error");
    expect(state?.error).toMatchObject({ message: "boom" });
  });
});

describe("useMemberClassLabels", () => {
  it("labels a multiclass member with every class (#1284) and sums the level", async () => {
    const members = [{ id: "m1", level: 1 }, { id: "m2", level: 1 }];
    const { labelOf, levelOf } = run(() => useMemberClassLabels(members));
    await flushPromises();
    expect(labelOf("m1")).toBe("Fighter 4 / Wizard 3");
    expect(labelOf("m2")).toBe("Rogue");
    expect(levelOf(members[0]!)).toBe(7);
  });

  it("is empty for a classless member and keeps its own level", async () => {
    const members = [{ id: "classless", level: 5 }, { id: "m2", level: 1 }];
    const { labelOf, levelOf } = run(() => useMemberClassLabels(members));
    await flushPromises();
    expect(labelOf("classless")).toBe("");
    expect(levelOf(members[0]!)).toBe(5);
  });

  it("follows a changing roster", async () => {
    const members = ref([{ id: "m2", level: 1 }]);
    const { labelOf } = run(() => useMemberClassLabels(members));
    await flushPromises();
    expect(labelOf("m1")).toBe("");
    members.value = [...members.value, { id: "m1", level: 1 }];
    await flushPromises();
    expect(labelOf("m1")).toBe("Fighter 4 / Wizard 3");
  });

  it("reads a member of the active campaign from the campaign-wide rows and asks for no ids; a member of another campaign is read by id (#1291)", async () => {
    useCampaignStore().activeCampaignId = "camp-1";
    const members = [
      { id: "m1", level: 1, campaign_id: "camp-1" },
      { id: "m2", level: 1, campaign_id: "camp-2" },
    ];
    const { labelOf } = run(() => useMemberClassLabels(members));
    await flushPromises();
    const selects = fake.calls.filter((c) => c.op === "select");
    const byId = selects.filter((c) => c.filters.some((f) => f.op === "in"));
    const campaignWide = selects.filter((c) => c.filters.some((f) => f.column === "party_members.campaign_id"));
    expect(campaignWide).toHaveLength(1);
    expect(byId).toHaveLength(1);
    // Only the member from elsewhere was asked for by id: the active campaign's member rides the campaign-wide read.
    expect(byId[0]?.filters.find((f) => f.op === "in")?.value).toEqual(["m2"]);
    expect(labelOf("m2")).toBe("Rogue");
  });

  it("sends no by-id request when every member belongs to the active campaign", async () => {
    useCampaignStore().activeCampaignId = "camp-1";
    run(() => useMemberClassLabels([{ id: "m1", level: 1, campaign_id: "camp-1" }]));
    await flushPromises();
    expect(fake.calls.filter((c) => c.op === "select" && c.filters.some((f) => f.op === "in"))).toEqual([]);
  });
});
