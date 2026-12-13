import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { defineComponent, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import { useOffBookMatches } from "./useOffBookMatches";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/composables/library/useEnabledSources", () => ({ useLibrarySourceSlugs: () => ({ slugs: ref(["srd-2024"]) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));

describe("useOffBookMatches", () => {
  // Bug: a book that is already on was offered to be switched on.
  it("offers only books that are switched off", async () => {
    fake.seed("library_monsters", [
      { id: "a", name: "Bandit Captain", ruleset: "2024", source: "srd-2024", source_title: "SRD" },
      { id: "b", name: "Bandit Captain", ruleset: "2024", source: "tob", source_title: "Tome of Beasts" },
    ]);
    let query!: ReturnType<typeof useOffBookMatches>;
    const w = mount(
      defineComponent({
        setup() {
          query = useOffBookMatches("bandit");
          return () => null;
        },
      }),
      { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
    );
    await vi.waitFor(() => expect(query.data.value).toBeDefined());
    await flushPromises();
    expect(query.data.value).toEqual([{ source: "tob", source_title: "Tome of Beasts" }]);
    w.unmount();
  });
});
