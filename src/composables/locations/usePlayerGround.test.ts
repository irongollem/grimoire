import { defineComponent, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { describe, expect, it, vi } from "vitest";

const playingAsMemberId = ref<string | null>(null);
vi.mock("@/aiTable/public/table", () => ({
  useTableUiStore: () => ({ get playingAsMemberId() { return playingAsMemberId.value; } }),
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));

import { usePlayerGround } from "./usePlayerGround";

const answer = (result: unknown) => ({ single: async () => result });

async function read(place: string | null) {
  let ground!: ReturnType<typeof usePlayerGround>;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(
    defineComponent({ setup() { ground = usePlayerGround(() => place); return () => null; } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  await flushPromises();
  return { ground, queryClient };
}

describe("usePlayerGround", () => {
  it("reads the squares as the character the DM plays", async () => {
    playingAsMemberId.value = "ada";
    rpc.mockImplementation((_name: string, args: { p_play_as_member_id?: string }) =>
      answer({ data: args.p_play_as_member_id === "ada" ? { difficult: "1,1;-2,3", impassable: "4,4" } : { difficult: "", impassable: "" }, error: null }));
    const { ground } = await read("cave");
    expect(ground.value).toEqual({ difficult: new Set(["1,1", "-2,3"]), impassable: new Set(["4,4"]) });
    playingAsMemberId.value = null;
  });

  it("a failed read is an error, not a map with open ground everywhere", async () => {
    rpc.mockReturnValue(answer({ data: null, error: new Error("offline") }));
    const { queryClient } = await read("cave");
    expect(queryClient.getQueryCache().getAll()[0].state.status).toBe("error");
  });
});
