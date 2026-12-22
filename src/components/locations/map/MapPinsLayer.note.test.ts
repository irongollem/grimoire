/*
 * What the DM's map says about a pin whose place the party has not been shown (#1460): when players get the pin, and
 * whether the picture they see already names the place.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import MapPinsLayer from "./MapPinsLayer.vue";
// The layer loads the note when first shown; loaded here, it is there within a flush.
import "./MapPinNote.vue";
import type { MapPin } from "@/types/location.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

config.global.stubs = { ...config.global.stubs, AiImageBadge: true };

const pin = (visible = true): MapPin => ({ child_location_id: "hall", child_name: "Market Hall", child_type: "building", child_image_url: null, x: 0.4, y: 0.6, visible_to_players: visible });

function seed(audience: string, printed: string[] = ["MARKET HALL"]) {
  fake.seed("locations", [
    { id: "hall", name: "Market Hall", audience },
    { id: "ashby", name: "Ashby", audience: "party", map_url: "map.png", map_scale: null, map_recipe: { maker: "town", town: { seed: 1 }, printed } },
  ]);
}

/** The reads chain (the place, then its map, then the names), so wait until nothing more starts. */
async function settle(client: QueryClient) {
  for (let turn = 0; turn < 6; turn++) {
    await flushPromises();
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
  }
}

async function note(over: Record<string, unknown> = {}) {
  setActivePinia(createPinia());
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = mount(MapPinsLayer, {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    props: { pins: [pin()], children: [], mapKey: "ashby", mode: "view", interaction: "select", selectedId: "hall", showHiddenPins: true, scale: 1, toImageFraction: () => null, ...over },
  });
  await settle(client);
  const found = wrapper.find('[data-testid="pin-note"]');
  return { wrapper, client, text: found.exists() ? found.text() : "" };
}

/** Edit mode: the pill with the eye opens under the cursor. */
async function eyeNote(over: Record<string, unknown> = {}) {
  const { wrapper, client } = await note({ mode: "edit", selectedId: null, ...over });
  await wrapper.find('[data-pin-id="hall"]').trigger("pointerenter", { pointerType: "mouse" });
  await settle(client);
  const found = wrapper.find('[data-testid="pin-note"]');
  return found.exists() ? found.text() : "";
}

beforeEach(() => fake.reset());
enableAutoUnmount(afterEach);

describe("a pin's note on the DM's map", () => {
  it("says the picture names a place the party has not been shown", async () => {
    seed("none");
    expect((await note()).text).toContain("printed on the map picture");
  });

  it("says so for a place only named characters have been shown (bug: the others read its name)", async () => {
    seed("members");
    expect((await note()).text).toContain("printed on the map picture");
  });

  it("says nothing for a revealed place, or one whose name the picture leaves off", async () => {
    seed("party");
    expect((await note()).text).toBe("");
    fake.reset();
    seed("none", ["Temple"]);
    expect((await note()).text).toBe("");
  });

  it("asks nothing and says nothing on a player's map", async () => {
    seed("none");
    const read = vi.spyOn(fake.client, "from");
    expect((await note({ showHiddenPins: false })).text).toBe("");
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it("tells the DM at the eye that players get the pin once the place is revealed", async () => {
    seed("none", []);
    expect(await eyeNote()).toContain("once the place is revealed");
  });

  it("does not promise a hidden pin, or one of a revealed place", async () => {
    seed("none", []);
    expect(await eyeNote({ pins: [pin(false)] })).toBe("");
    fake.reset();
    seed("party", []);
    expect(await eyeNote()).toBe("");
  });
});
