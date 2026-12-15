/**
 * Ask Grimoire (#1449 round 4b): the Tavern and Shop cards' Roll route. STUB: round 4b's tavern executor owns this file.
 * `usePlaceRollAdapter(kind)` is the one adapter both use (`shopAskAdapter.ts` only names the kind).
 */
import type { AskRollAdapter } from "@/lib/ask/askAdapter";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";

export type PlaceRollKind = "tavern" | "shop";

export function usePlaceRollAdapter(kind: PlaceRollKind): AskRollAdapter {
  return {
    id: kind,
    quote: () => ({ lines: [], total: 0, block: null }),
    roll: async () => ({ ok: false, result: failedRun(kind, "This roll is not built yet.") }),
  };
}

export default function useTavernAskAdapter(): AskRollAdapter {
  return usePlaceRollAdapter("tavern");
}
