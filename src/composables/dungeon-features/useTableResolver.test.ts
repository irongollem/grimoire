import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import { useEnabledSources } from "@/composables/library/useEnabledSources";
import { useTableResolver } from "./useTableResolver";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));

async function resolverWhen(wanted: () => boolean, alongside: () => void = () => {}) {
  let resolver!: ReturnType<typeof useTableResolver>;
  mount(
    defineComponent({
      setup() {
        alongside();
        resolver = useTableResolver(wanted);
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  await flushPromises();
  return resolver;
}

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = { id: "c1", user_id: "dm" } as Campaign;
  fake.seed("roll_tables", [{ id: "own", user_id: "dm", campaign_id: "c1", name: "Weather" }]);
  fake.seed("campaign_enabled_sources", [{ id: "s1", campaign_id: "c1", source_slug: "grimoire" }]);
  fake.seed("library_roll_tables", [
    { id: "grimoire_road", source: "grimoire", name: "Road" },
    { id: "other_road", source: "switched-off", name: "Other road" },
  ]);
});

describe("useTableResolver", () => {
  it("resolves the campaign's tables and those of switched-on books only", async () => {
    const { resolve, nameOf } = await resolverWhen(() => true);
    expect([nameOf("own"), nameOf("grimoire_road")]).toEqual(["Weather", "Road"]);
    expect(resolve("other_road")).toBeNull();
  });

  // It sits on the dashboard, where an unasked-for read costs every page load.
  it("reads nothing until it is wanted, then reads", async () => {
    const wanted = ref(false);
    const { tables, isLoading } = await resolverWhen(() => wanted.value);
    expect(fake.calls).toEqual([]);
    expect(isLoading.value).toBe(false);
    wanted.value = true;
    await flushPromises();
    expect(tables.value).toHaveLength(2);
  });

  // Another panel having read the switched-on books must not be enough to read their tables.
  it("leaves the library alone when unwanted even with the books already known", async () => {
    await resolverWhen(() => false, () => useEnabledSources());
    expect(fake.calls.map((c) => c.target)).toEqual(["campaign_enabled_sources"]);
  });
});
