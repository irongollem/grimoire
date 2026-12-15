/** Ask Grimoire (#1449 round 4b): the wilderness encounter card's Roll route. STUB: round 4b's wilderness executor owns this file. */
import type { AskRollAdapter } from "@/lib/ask/askAdapter";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";

export default function useWildernessAskAdapter(): AskRollAdapter {
  return {
    id: "wilderness",
    quote: () => ({ lines: [], total: 0, block: null }),
    roll: async () => ({ ok: false, result: failedRun("wilderness", "This roll is not built yet.") }),
  };
}
