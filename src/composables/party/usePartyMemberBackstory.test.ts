import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { fetchBackstoryOpening, saveBackstoryOpening, useBackstoryOpening, useSaveBackstoryOpening } from "./usePartyMemberBackstory";

beforeEach(() => fake.reset());

describe("fetchBackstoryOpening", () => {
  // Bug caught: no row (nothing written yet, or a caller RLS shows nothing) thrown as an error, so a new character's editor failed.
  it("is null when there is no row", async () => {
    expect(await fetchBackstoryOpening("pm1")).toBeNull();
  });

  // Bug caught: the read not scoped to the member, so another character's opening came back.
  it("returns this character's opening and not another's", async () => {
    fake.seed("party_member_backstories", [
      { party_member_id: "pm2", opening: "other" },
      { party_member_id: "pm1", opening: "mine" },
    ]);
    expect(await fetchBackstoryOpening("pm1")).toBe("mine");
  });

  // Bug caught: `data` destructured alone, so a failed read looked like "no opening" and an autosave then overwrote it.
  it("throws a read error instead of answering null", async () => {
    fake.failNext("party_member_backstories", { message: "boom" });
    await expect(fetchBackstoryOpening("pm1")).rejects.toThrow("boom");
  });
});

describe("saveBackstoryOpening", () => {
  // Bug caught: an insert instead of an upsert, so the second save of an opening hit the unique party_member_id.
  it("creates the row, then updates the same row", async () => {
    await saveBackstoryOpening("pm1", "first");
    await saveBackstoryOpening("pm1", "second");
    expect(fake.rows("party_member_backstories")).toEqual([expect.objectContaining({ party_member_id: "pm1", opening: "second" })]);
  });

  // Bug caught: a refused write swallowed, so the editor said "Saved" over nothing.
  it("throws a write error", async () => {
    fake.failNext("party_member_backstories", { message: "denied", code: "42501" });
    await expect(saveBackstoryOpening("pm1", "x")).rejects.toThrow("denied");
  });
});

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
