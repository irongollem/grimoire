/** Ask Grimoire (#1449 round 4b): the Hoard card's Roll route. STUB: round 4b's hoard executor owns this file. */
import type { AskRollAdapter } from "@/lib/ask/askAdapter";
import { failedRun } from "@/ai/ask/adapters/askAdapterKit";

export default function useHoardAskAdapter(): AskRollAdapter {
  return {
    id: "hoard",
    quote: () => ({ lines: [], total: 0, block: null }),
    roll: async () => ({ ok: false, result: failedRun("hoard", "This roll is not built yet.") }),
  };
}
