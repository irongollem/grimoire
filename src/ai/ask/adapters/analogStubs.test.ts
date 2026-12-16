import { describe, expect, it, vi } from "vitest";
import { isPreviewAdapter, isRollOnlyAdapter, type AnyAskAdapter } from "@/lib/ask/askAdapter";
// The wilderness adapter reads the Atlas, the Bestiary, the tables and the party through vue-query hooks, which need a component.
vi.mock("@/composables/ask/useFamiliarTables", () => ({ useFamiliarTables: () => ({ ready: { value: false }, failed: { value: false }, resolve: () => null }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: () => ({ data: { value: undefined } }) }));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({ useMonsterIndex: () => ({ data: { value: undefined }, isLoading: { value: false } }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@/composables/encounters/useGenerateEncounter", () => ({ useGenerateEncounter: () => ({ saveStartedEncounter: vi.fn() }) }));

import useWildernessAskAdapter from "./wildernessAskAdapter";

const proposal = { proposalId: "p", generator: "tavern", concept: "", inputs: {} };

describe("the round 4b roll-only adapters", () => {
  const made: [string, () => AnyAskAdapter][] = [["wilderness", useWildernessAskAdapter]];

  // Bug caught: an adapter with a `run` or `preview` slipping in, so the card would draw a gilt button that spends credits on a generator with no AI route.
  // Bug caught: the registry's file-by-id lookup refusing the adapter because it answers to another id (shop answering "tavern").
  it.each(made)("%s answers to its own id, can only be rolled and is free", (id, make) => {
    const adapter = make();
    expect(adapter.id).toBe(id);
    expect(isRollOnlyAdapter(adapter)).toBe(true);
    expect(isPreviewAdapter(adapter)).toBe(false);
    expect(adapter.quote({ ...proposal, generator: id }, {})).toMatchObject({ total: 0, block: null });
  });
});
