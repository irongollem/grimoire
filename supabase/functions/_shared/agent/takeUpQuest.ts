// `take_up_quest`: the party takes on work the campaign had ready (#1419 story 4b).
//
// The quest must be one of this turn's Hooks (`hooks.ts`), so an id the narrator made up, or a quest that is already
// under way, is refused. The move is queued with the turn's other quest moves and made only if the turn is kept, by
// opening a thread at the quest's entry beat (`open_quest_thread`, as the quest screen does). Pure: no I/O.

import type { AgentTool } from "./types.ts";
import type { Hook } from "./hooks.ts";
import type { QuestMove } from "./quests.ts";

export const TAKE_UP_QUEST_TOOL_NAME = "take_up_quest";
/** The reason written on the quest's log when the table takes it up. */
export const TAKEN_UP_REASON = "Taken up at the table";

export const TAKE_UP_QUEST_TOOL: AgentTool = {
  name: TAKE_UP_QUEST_TOOL_NAME,
  description:
    'The player\'s character agrees to take on work listed under "Hooks". Call it in the reply where they agree, with ' +
    "the quest's id exactly as listed. The quest begins when the turn is kept; it cannot be undone.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: { quest_id: { type: "string", description: 'The quest\'s id, exactly as listed under "Hooks".' } },
    required: ["quest_id"],
  },
};

export type TakeUp = { ok: true; move: QuestMove | null; says: string } | { ok: false; error: string };

/**
 * `move` is null when this turn already queued the same quest: the narrator is told it stands, and nothing is queued twice.
 */
export function planTakeUp(hooks: readonly Hook[], queued: readonly QuestMove[], input: Record<string, unknown>): TakeUp {
  const id = input.quest_id;
  if (typeof id !== "string" || id.trim() === "") return { ok: false, error: 'quest_id is required: the quest\'s id exactly as listed under "Hooks".' };
  const hook = hooks.find((h) => h.questId === id);
  if (hook === undefined) {
    return { ok: false, error: 'That quest is not listed under "Hooks" this turn, so nothing was changed. Only work listed there can be taken up; use its id exactly as listed.' };
  }
  if (queued.some((m) => m.kind === "open" && m.questId === id)) {
    return { ok: true, move: null, says: `"${hook.title}" is already being taken up in this reply. Go on with the story.` };
  }
  return {
    ok: true,
    move: { kind: "open", questId: hook.questId, beatId: hook.entryBeatId, label: hook.title, reason: TAKEN_UP_REASON },
    says: `When the turn is kept, the party takes up "${hook.title}". Go on with the story.`,
  };
}
