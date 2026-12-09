import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { flushPromises } from "@vue/test-utils";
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

vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { stem: string }) =>
    key.stem === "u/ai" ? { model: "gpt-image-2", provider: "openai", edited: false } : null,
  ),
}));

import { forgetAiArtAnswers, useHideAiArt } from "@/composables/ai/useHideAiArt";
import { usePlaceNook } from "./usePlaceNook";

const playerNook = { id: "n1", title: "player's", still_url: null, scene: { stack: [] } };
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

describe("usePlaceNook and Hide AI art (#1178)", () => {
  const AI = "https://cdn.test/npc-portraits/u/ai.webp";
  const HUMAN = "https://cdn.test/npc-portraits/u/drawn.webp";
  const layer = (id: string, src: string) => ({ kind: "layer", id, src });
  const nookWith = (srcs: string[], still: string | null = null) => ({
    id: "n1",
    still_url: still,
    scene: { stack: srcs.map((s, i) => layer(`l${i}`, s)) },
  });
  const { setHideAiArt } = useHideAiArt();
  beforeEach(() => forgetAiArtAnswers());
  afterEach(() => setHideAiArt(false));

  // Bug caught: a nook whose one layer is AI still plays, with the AI picture in it.
  it("shows no nook when any one of its layers is AI-made, and the whole nook once all are not", async () => {
    setHideAiArt(true);
    reads.player = nookWith([HUMAN, AI]);
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    expect(nook.value).toBeNull(); // answers not in yet: fail closed
    await flushPromises();
    expect(nook.value).toBeNull();
    reads.player = nookWith([HUMAN]);
    const clean = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    await flushPromises();
    expect(clean.nook.value).toBe(reads.player);
  });

  // Bug caught: the nook's own still is left out of the check, so an AI first frame still plays.
  it("shows no nook when only its still is AI-made", async () => {
    setHideAiArt(true);
    reads.player = nookWith([HUMAN], AI);
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    await flushPromises();
    expect(nook.value).toBeNull();
  });

  // Bug caught: a viewer with the switch off loses nooks.
  it("keeps an AI nook with the switch off", async () => {
    reads.player = nookWith([AI]);
    const { nook } = usePlaceNook(ref({ id: "l1", book_nook_id: "n1" }));
    await flushPromises();
    expect(nook.value).toBe(reads.player);
  });
});
