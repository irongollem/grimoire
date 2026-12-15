import { describe, expect, it } from "vitest";
import { isPreviewAdapter, isRollOnlyAdapter, type AnyAskAdapter } from "@/lib/ask/askAdapter";
import useHoardAskAdapter from "./hoardAskAdapter";
import useShopAskAdapter from "./shopAskAdapter";
import useTavernAskAdapter from "./tavernAskAdapter";
import useWildernessAskAdapter from "./wildernessAskAdapter";

const proposal = { proposalId: "p", generator: "tavern", concept: "", inputs: {} };

describe("the round 4b roll-only adapters", () => {
  const made: [string, () => AnyAskAdapter][] = [["tavern", useTavernAskAdapter], ["shop", useShopAskAdapter], ["hoard", useHoardAskAdapter], ["wilderness", useWildernessAskAdapter]];

  // Bug caught: an adapter with a `run` or `preview` slipping in, so the card would draw a gilt button that spends credits on a generator with no AI route.
  // Bug caught: the registry's file-by-id lookup refusing the adapter because it answers to another id (shop answering "tavern").
  it.each(made)("%s answers to its own id, can only be rolled and is free", (id, make) => {
    const adapter = make();
    expect(adapter.id).toBe(id);
    expect(isRollOnlyAdapter(adapter)).toBe(true);
    expect(isPreviewAdapter(adapter)).toBe(false);
    expect(adapter.quote({ ...proposal, generator: id }, {})).toEqual({ lines: [], total: 0, block: null });
  });
});
