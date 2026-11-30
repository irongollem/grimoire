import { mount } from "@vue/test-utils";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ref } from "vue";
import PuzzleRevealControl from "./PuzzleRevealControl.vue";
import type { PuzzleRoom } from "@/types/puzzle.types";

const save = vi.hoisted(() => vi.fn());

vi.mock("@/composables/dungeon-features/usePuzzles", () => ({ useUpdatePuzzle: () => ({ mutate: save }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([{ id: "p1" }, { id: "p2" }]) }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c-active" }) }));

function puzzle(over: Partial<PuzzleRoom> = {}): PuzzleRoom {
  return {
    id: "pz1", name: "Riddle Door", hints: [{ order: 1, text: "a" }], shared_hints: [1], campaign_id: null,
    audience: "nobody", audience_members: [], ...over,
  } as unknown as PuzzleRoom;
}

function mountControl(p: PuzzleRoom) {
  return mount(PuzzleRevealControl, { props: { puzzle: p }, global: { stubs: { RevealControl: true, RevealOption: true } } });
}

/** The control owns the adapter; drive it the way RevealControl does. */
function adapterOf(w: ReturnType<typeof mountControl>) {
  return w.findComponent({ name: "RevealControl" }).props("adapter") as { setWholeParty(): void; unshare(): void; toggleMember(id: string): void };
}

describe("PuzzleRevealControl", () => {
  beforeEach(() => save.mockClear());

  // Bug: sharing a general puzzle left it unscoped, so get_player_visible_puzzles (found by campaign_id) never showed it.
  it("shares with the whole party as the party itself and scopes a general puzzle to this campaign", () => {
    adapterOf(mountControl(puzzle())).setWholeParty();
    expect(save).toHaveBeenCalledWith({
      id: "pz1",
      update: { audience: "party", audience_members: [], shared_hints: [1], campaign_id: "c-active" },
    });
  });

  // Bug: ticking one character wrote a bare list, or kept the hint ladder of a hidden puzzle.
  it("writes named members when one character is ticked", () => {
    adapterOf(mountControl(puzzle({ campaign_id: "c-own" }))).toggleMember("p1");
    expect(save).toHaveBeenCalledWith({
      id: "pz1",
      update: { audience: "members", audience_members: ["p1"], shared_hints: [1], campaign_id: "c-own" },
    });
  });

  it("hiding clears the hint ladder and leaves the scope alone", () => {
    adapterOf(mountControl(puzzle({ audience: "party", campaign_id: "c-own" }))).unshare();
    expect(save).toHaveBeenCalledWith({
      id: "pz1",
      update: { audience: "nobody", audience_members: [], shared_hints: [], campaign_id: "c-own" },
    });
  });
});
