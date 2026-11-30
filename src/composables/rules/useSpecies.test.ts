import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";

const mocks = vi.hoisted(() => ({
  log: [] as string[],
  speciesWriteError: null as Error | null,
}));

// One recorder for every call: the order of writes is what is under test.
vi.mock("@/lib/supabase", () => ({
  getCurrentUser: () => ({ id: "u1" }),
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: "s1", user_id: "u1", campaign_id: null, ruleset: null, source: null, features: { "1": ["keep", "drop"] }, subraces: null },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: (_c: string, id: string) => {
          mocks.log.push(`update ${table} ${id}`);
          return Object.assign(Promise.resolve({ error: null }), {
            select: () => ({ single: async () => ({ data: { id }, error: table === "species" ? mocks.speciesWriteError : null }) }),
          });
        },
      }),
      delete: () => ({
        in: async (_c: string, ids: string[]) => {
          mocks.log.push(`delete ${table} ${ids.join(",")}`);
          return { error: null };
        },
      }),
    }),
  },
}));
vi.mock("@/lib/storage", () => ({ deleteUnreferencedByPublicUrl: vi.fn() }));
vi.mock("@/composables/library/useEnabledSources", () => ({ useLibrarySourceSlugs: () => ({ slugs: { value: [] }, isLoading: { value: false } }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({}) }));

const { useUpdateSpecies } = await import("./useSpecies");

function updater() {
  let result!: ReturnType<typeof useUpdateSpecies>;
  mount(
    defineComponent({
      setup() {
        result = useUpdateSpecies();
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
  );
  return result;
}

describe("updating a species' traits", () => {
  beforeEach(() => {
    mocks.log.length = 0;
    mocks.speciesWriteError = null;
  });

  // Bug caught: the dropped trait rows were deleted before the species row was written, so a failed write left the
  // species listing rows that no longer exist.
  it("deletes the rows the drafts dropped only after the species no longer lists them", async () => {
    await updater().mutateAsync({ id: "s1", update: { traits: [{ id: "keep", name: "K", description: "", mechanics: {} }] } });
    expect(mocks.log).toEqual(["update class_features keep", "update species s1", "delete class_features drop"]);
  });

  it("deletes nothing when the species write fails", async () => {
    mocks.speciesWriteError = new Error("denied");
    await expect(
      updater().mutateAsync({ id: "s1", update: { traits: [{ id: "keep", name: "K", description: "", mechanics: {} }] } }),
    ).rejects.toThrow("denied");
    expect(mocks.log.some((l) => l.startsWith("delete"))).toBe(false);
  });
});
