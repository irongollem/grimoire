import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

// #972: a panel that stays mounted behind a closed lid (the chat, the AI
// generators) runs these hooks on every page. Closed, they must send nothing.

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const ui = vi.hoisted(() => ({ playingAs: false, playingAsMemberId: null as string | null }));

vi.mock("@/lib/supabase", () => ({ getCurrentUser: () => ({ id: "user-1" }), supabase: fake.client }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ui }));

import { usePlayerItemProjection } from "@/composables/items/useItems";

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

beforeEach(() => {
  fake.reset();
  ui.playingAs = false;
  ui.playingAsMemberId = null;
});

describe("closed panels fetch nothing (#972)", () => {
  it("usePlayerItemProjection with enabled false sends no request, in either mode", async () => {
    run(() => usePlayerItemProjection(() => ({ enabled: false })));
    ui.playingAs = true;
    run(() => usePlayerItemProjection(() => ({ enabled: false })));
    await flushPromises();
    expect(fake.calls).toEqual([]);
  });

  it("a player reads the gated projection and never the library or the DM's own table", async () => {
    fake.onRpc("get_player_visible_items", () => [{ id: "i1", name: "Rope" }]);
    fake.seed("items", [{ id: "dm-only", name: "Secret key" }]);
    const items = run(() => usePlayerItemProjection());
    await flushPromises();
    expect(items.data.value?.map((i) => i.id)).toEqual(["i1"]);
    expect(fake.calls.map((c) => c.target)).toEqual(["get_player_visible_items"]);
  });

  it("the DM playing a character reads the projection naming that character, never the items table", async () => {
    ui.playingAs = true;
    ui.playingAsMemberId = "m1";
    fake.onRpc("get_player_visible_items", () => [{ id: "held", name: "Lantern" }]);
    fake.seed("items", [{ id: "dm-item", name: "Lantern" }]);
    const items = run(() => usePlayerItemProjection());
    await flushPromises();
    // Fails if playing a character reads the DM's own rows again: it reads what that character's player reads.
    expect(items.data.value?.map((i) => i.id)).toEqual(["held"]);
    expect(fake.calls.map((c) => c.target)).toEqual(["get_player_visible_items"]);
    expect(fake.calls[0].payload).toEqual({ p_play_as_member_id: "m1" });
  });
});
