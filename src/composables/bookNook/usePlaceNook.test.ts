import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { ref } from "vue";
import { useTableUiStore } from "@/aiTable/public/table";

const reads = vi.hoisted(() => ({
  player: undefined as unknown,
  playerId: undefined as unknown,
  playerNookId: undefined as unknown,
}));
vi.mock("@/composables/bookNook/usePlayerBookNook", () => ({
  usePlayerBookNook: (id: unknown, nookId: unknown) => {
    reads.playerId = id;
    reads.playerNookId = nookId;
    return { data: { get value() { return reads.player; } } };
  },
}));

import { usePlaceNook } from "./usePlaceNook";

const playerNook = { id: "n1", title: "player's" };
const value = (r: unknown) => (r as { value: unknown }).value;

beforeEach(() => {
  setActivePinia(createPinia());
  reads.player = playerNook;
});

// Playing a character is kept for the tab in session storage; a test must not hand it to the next one.
afterEach(() => safeSessionStorage().clear());

describe("usePlaceNook", () => {
  it("a player reads the nook through the player rpc, keyed by place", () => {
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    expect(nook.value).toBe(playerNook);
    expect(value(reads.playerId)).toBe("l1");
  });

  it("the player's read is keyed by the place's nook too, so a place switching nooks is a new query", () => {
    const place = ref({ id: "l1", book_nook_id: "n1" });
    usePlaceNook(place);
    expect(value(reads.playerNookId)).toBe("n1");
    place.value = { id: "l1", book_nook_id: "n2" };
    expect(value(reads.playerNookId)).toBe("n2");
  });

  it("the DM playing a character reads through the same rpc, which names the character: the player's nook, not the DM's own", () => {
    useTableUiStore().enterTablePlay("m1");
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    expect(nook.value).toBe(playerNook);
    expect(value(reads.playerId)).toBe("l1");
  });

  it("a place with no book_nook_id shows none and asks nothing, even if a stale answer is cached", () => {
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: null }));
    expect(nook.value).toBeNull();
    expect(value(reads.playerId)).toBeNull();
  });

  it("a hidden place (the rpc answers nothing) shows none", () => {
    reads.player = null;
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    expect(nook.value).toBeNull();
  });

  it("no place yields null", () => {
    expect(usePlaceNook(ref(null)).nook.value).toBeNull();
  });
});
