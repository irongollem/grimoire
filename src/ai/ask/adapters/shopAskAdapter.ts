/** Ask Grimoire (#1449 round 4b): the Shop card's adapter is the tavern's, told it is a shop (the registry finds a file by the id). */
import type { AskRollAdapter } from "@/lib/ask/askAdapter";
import { usePlaceRollAdapter } from "@/ai/ask/adapters/tavernAskAdapter";

export default function useShopAskAdapter(): AskRollAdapter {
  return usePlaceRollAdapter("shop");
}
