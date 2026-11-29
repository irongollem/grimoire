import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useBackstoryOpening, useSaveBackstoryOpening } from "./usePartyMemberBackstory";

beforeEach(() => fake.reset());

describe("hooks", () => {
  function mountHooks(id: string | null) {
    let out!: { opening: ReturnType<typeof useBackstoryOpening>; save: ReturnType<typeof useSaveBackstoryOpening> };
    mount(
      defineComponent({
        setup() {
          out = { opening: useBackstoryOpening(() => id), save: useSaveBackstoryOpening() };
          return () => h("div");
        },
      }),
      { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
    );
    return out;
  }

  // Bug caught: a read with no id, which asks the database for "undefined".
  it("reads nothing without a character", async () => {
    const { opening } = mountHooks(null);
    await flushPromises();
    expect(opening.fetchStatus.value).toBe("idle");
    expect(fake.calls.filter((c) => c.target === "party_member_backstories")).toEqual([]);
  });

  // Bug caught: the mutation not updating the cache, so the editor reopened on the opening from before the save.
  it("shows a saved opening straight away", async () => {
    const { opening, save } = mountHooks("pm1");
    await flushPromises();
    expect(opening.data.value).toBeNull();
    await save.mutateAsync({ partyMemberId: "pm1", opening: "written" });
    await flushPromises();
    expect(opening.data.value).toBe("written");
  });
});
