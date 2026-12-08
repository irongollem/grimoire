// Hooks: work the campaign has ready that nobody has taken up (#1419 story 4b).
//
// Seen live (7 Dec 2026): the party sat in the inn for many turns and nothing offered them work, while the campaign
// held quests that no thread was running. The narrator is shown those quests as "Hooks" (a few, the nearest first),
// may have a character offer one in its own words, and records that the party took it up with `take_up_quest`
// (`takeUpQuest.ts`). When a long stretch passes with no quest moving, the state also carries a ruling to let one
// be offered. Pure: the rows are read by `agent-turn/hooksIo.ts`, the stored turns by the caller.

import { QUEST_BEAT_TOOL, QUEST_CLOCK_TOOL, QUEST_OBJECTIVE_TOOL, QUEST_ROUTE_TOOL } from "./quests.ts";
import { FIRE_CONSEQUENCE_TOOL_NAME } from "./consequence.ts";
import { TAKE_UP_QUEST_TOOL_NAME } from "./takeUpQuest.ts";
import { isRecord } from "./parse.ts";
import type { StoredTurn } from "./transcript.ts";

/** Hooks shown in one turn: a handful, not the campaign's whole quest book. */
export const MAX_HOOKS = 5;
/** Player turns without a quest moving before the state asks for one to be offered. app convention (#1419 story 4b). */
export const QUIET_TURNS = 3;

/** A quest nobody has begun, as the narrator is told of it. */
export interface Hook {
  questId: string;
  title: string;
  /** The giver's name as the party may know it (a disguise is used while it holds); null when the quest has no giver. */
  giver: string | null;
  /** The name of the place the quest is set at; null when it has none. */
  place: string | null;
  /** The place's id, so the nearest can be chosen; null when the quest has none. */
  placeId: string | null;
  /** The beat a thread opens at: a quest with none cannot be taken up and is never a hook. */
  entryBeatId: string;
}

/**
 * The hooks to show: those at the party's place first, then at the places above it (nearest first), then the rest,
 * each group by title, at most MAX_HOOKS. `chain` is the party's place and the places above it, in that order
 * (`placeAndAbove` keeps insertion order).
 */
export function chooseHooks(hooks: readonly Hook[], chain: readonly string[]): Hook[] {
  const rank = (h: Hook): number => {
    const at = h.placeId === null ? -1 : chain.indexOf(h.placeId);
    return at === -1 ? chain.length : at;
  };
  return [...hooks]
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title))
    .slice(0, MAX_HOOKS);
}

const HEADING = "## Hooks";

/** The section for the state; "" when there is nothing to offer. */
export function hooksSection(hooks: readonly Hook[]): string {
  if (hooks.length === 0) return "";
  const lines = [
    HEADING,
    "",
    "Work the campaign has ready that nobody has taken up. A character who gives it, or knows of it, may offer it in " +
      "their own words. When the player's character agrees to take one on, call take_up_quest with its id.",
    "",
  ];
  for (const h of hooks) {
    const who = h.giver === null ? "" : `, given by ${h.giver}`;
    const where = h.place === null ? "" : `, at ${h.place}`;
    lines.push(`- "${h.title}"${who}${where} (quest id ${h.questId})`);
  }
  return lines.join("\n");
}

/** The tools whose kept call means a quest moved or began. `pressure` is the turn's own clock, not the story's. */
const QUEST_TOUCH: ReadonlySet<string> = new Set([
  QUEST_ROUTE_TOOL,
  QUEST_BEAT_TOOL,
  QUEST_OBJECTIVE_TOOL,
  QUEST_CLOCK_TOOL,
  FIRE_CONSEQUENCE_TOOL_NAME,
  TAKE_UP_QUEST_TOOL_NAME,
]);

/**
 * How many player turns have passed since a stored turn touched a quest (a move or a thread opened, whose call was
 * not refused), counted over the stored rows of this sitting. With none ever, every player turn counts. A player
 * turn is a user row that carries what the player said or did; a tool result or a correction is not one.
 */
export function quietTurns(stored: readonly StoredTurn[]): number {
  const rows = [...stored].sort((a, b) => a.seq - b.seq);
  const refused = new Set<string>();
  for (const row of rows) {
    if (!Array.isArray(row.blocks)) continue;
    for (const b of row.blocks) if (isRecord(b) && b.type === "tool_result" && b.isError === true && typeof b.callId === "string") refused.add(b.callId);
  }
  let quiet = 0;
  for (const row of rows) {
    if (!Array.isArray(row.blocks)) continue;
    for (const b of row.blocks) {
      if (!isRecord(b)) continue;
      if (row.role === "user" && b.type === "text" && isRecord(b.player) && (b.player.kind === "say" || b.player.kind === "do")) quiet += 1;
      if (row.role === "assistant" && b.type === "tool_call" && typeof b.name === "string" && QUEST_TOUCH.has(b.name) && !(typeof b.id === "string" && refused.has(b.id))) quiet = 0;
    }
  }
  return quiet;
}

/**
 * The ruling the state carries when the sitting has been quiet for QUIET_TURNS player turns or more, no thread is
 * running and there is a hook to offer; "" otherwise. `threadsRunning` is null when the quests could not be read:
 * that is not known to be none, so nothing is asked.
 */
export function hookNudge(input: { quiet: number; threadsRunning: number | null; hooks: readonly Hook[] }): string {
  if (input.hooks.length === 0 || input.threadsRunning === null || input.threadsRunning > 0) return "";
  if (input.quiet < QUIET_TURNS) return "";
  return `No quest has moved for ${input.quiet} turns. Within the next two, let a character here offer one of the Hooks, in their own words.`;
}
