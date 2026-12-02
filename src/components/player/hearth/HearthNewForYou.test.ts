import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ref } from "vue";
import type { UnreadItem } from "@/composables/player/usePlayerUnread";

const items = ref<UnreadItem[]>([]);
const npcEnabled = vi.fn<() => boolean>();
const placeEnabled = vi.fn<() => boolean>();
const npcs = ref<{ id: string; name: string | null; player_visible_fields: string[] }[] | undefined>(undefined);
const places = ref<{ id: string; name: string }[] | undefined>(undefined);

vi.mock("@/composables/player/usePlayerUnread", () => ({ usePlayerUnread: () => ({ items }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useSharedNpcs: (enabled: () => boolean) => {
    npcEnabled.mockImplementation(enabled);
    return { data: npcs };
  },
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useSharedLocations: (enabled: () => boolean) => {
    placeEnabled.mockImplementation(enabled);
    return { data: places };
  },
}));

import HearthNewForYou from "./HearthNewForYou.vue";

const at = "2026-11-29T10:00:00Z";
const npc: UnreadItem = { kind: "npc", id: "n1", title: "Someone new", updatedAt: at, to: "/play/party" };
const place: UnreadItem = { kind: "location", id: "l1", title: "A new place", updatedAt: at, to: "/play/atlas" };
const quest: UnreadItem = { kind: "quest", id: "q1", title: "The lost bell", updatedAt: at, to: "/play" };

const mountList = () => mount(HearthNewForYou, { global: { stubs: { RouterLink: RouterLinkStub } } });

describe("HearthNewForYou", () => {
  beforeEach(() => {
    npcs.value = undefined;
    places.value = undefined;
  });

  // Bug caught: three new people read as three identical "Someone new" rows.
  it("names a new person and a new place from the lists the player may read", () => {
    items.value = [npc, place];
    npcs.value = [{ id: "n1", name: "Bram the ferryman", player_visible_fields: ["name"] }];
    places.value = [{ id: "l1", name: "The Sunken Mill" }];
    const text = mountList().text();
    expect(text).toContain("Bram the ferryman");
    expect(text).toContain("The Sunken Mill");
    expect(text).not.toContain("Someone new");
  });

  // Bug caught: a person whose name the DM did not reveal shows a blank row, or the list throws while loading.
  it("keeps the generic title while the list loads or when the name is hidden", () => {
    items.value = [npc];
    expect(mountList().text()).toContain("Someone new");
    npcs.value = [{ id: "n1", name: null, player_visible_fields: [] }];
    expect(mountList().text()).toContain("Someone new");
  });

  // Bug caught: every Hearth load reading every NPC and place, new or not (perf budgets).
  it("reads the people and place lists only while a new one is on show", () => {
    items.value = [quest];
    mountList();
    expect(npcEnabled()).toBe(false);
    expect(placeEnabled()).toBe(false);
    items.value = [npc];
    expect(npcEnabled()).toBe(true);
    expect(placeEnabled()).toBe(false);
  });
});
