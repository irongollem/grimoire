// After a sitting ends, each NPC that was written an unfinished memory is checked for a fold (#1021): its oldest
// memories become part of its own summary once enough have piled up. The model call and the database are `foldOne`'s;
// what is decided here is the rule that matters at the end of a sitting: one character's failure never stops the rest,
// and every call that was made is billed.

import type { AgentUsage } from "../_shared/agent/types.ts";

export async function foldKeptMemories(input: {
  npcIds: readonly string[];
  /** Folds one NPC when due; the usage of its call, or null when none was due. */
  foldOne(npcId: string): Promise<AgentUsage | null>;
  bill(usage: AgentUsage): void;
}): Promise<void> {
  for (const id of input.npcIds) {
    try {
      const usage = await input.foldOne(id);
      if (usage !== null) input.bill(usage);
    } catch (error) {
      console.error("agent-leave: folding a character's memories failed:", error);
    }
  }
}
