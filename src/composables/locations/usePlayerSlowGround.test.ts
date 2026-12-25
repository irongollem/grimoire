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

import { usePlayerSlowGround } from "./usePlayerSlowGround";

async function read(place: string | null) {
  let slow!: ReturnType<typeof usePlayerSlowGround>;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(
    defineComponent({ setup() { slow = usePlayerSlowGround(() => place); return () => null; } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  await flushPromises();
  return { slow, queryClient };
}

describe("usePlayerSlowGround", () => {
  it("reads the squares as the character the DM plays", async () => {
    playingAsMemberId.value = "ada";
    rpc.mockImplementation(async (_name: string, args: { p_play_as_member_id?: string }) => ({ data: args.p_play_as_member_id === "ada" ? "1,1;-2,3" : "", error: null }));
    const { slow } = await read("cave");
    expect([...slow.value]).toEqual(["1,1", "-2,3"]);
    playingAsMemberId.value = null;
  });

  it("a failed read is an error, not a map without slow ground", async () => {
    rpc.mockResolvedValue({ data: null, error: new Error("offline") });
    const { queryClient } = await read("cave");
    expect(queryClient.getQueryCache().getAll()[0].state.status).toBe("error");
  });
});
