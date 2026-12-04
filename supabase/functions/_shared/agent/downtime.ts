// Downtime events at the AI table (#1222, story 11).
//
// When the story passes days of leisure or rest in a settlement, the narrator may decide something happens, as it
// decides what happens at a stop on the road: its own call, by pacing, never a flat chance. It draws from the
// campaign's own downtime deck, "The Interlude", with the deck's own rule (`drawFromDeck`): the DM's prepped backs for
// the activity first, else a weighted system seed. The narrator decides THAT something happens; the deck says WHAT.
//
// Pure: no I/O. The backs and the names of what they reward are read by the caller (`downtimeIo.ts`).

import { drawFromDeck } from "../../../../src/lib/downtime/downtimeDeck.ts";
import { DOWNTIME_ACTIVITIES, getDowntimeActivity } from "../../../../src/data/downtimeActivities.ts";
import { DOWNTIME_SEEDS } from "../../../../src/data/downtimeSeeds.ts";
import type { DowntimeDeckBack, DowntimeEffect, DowntimeSeed } from "../../../../src/types/downtime.types.ts";
import type { AgentTool } from "./types.ts";

export const DOWNTIME_TOOL_NAME = "downtime";

export const DOWNTIME_TOOL: AgentTool = {
  name: DOWNTIME_TOOL_NAME,
  description:
    "Draws a downtime event from the campaign's own deck (the Interlude) when the story passes days of leisure or " +
    "rest in a settlement: a night's carousing, weeks of crafting, lying low, a season of training. Whether " +
    "something happens is yours to decide, as a Dungeon Master does, by pacing and not by a quota: a quiet stretch " +
    "may be only told, and one that follows an eventful stretch is quiet. When you decide something does, name the " +
    "activity and the deck says what: a card with a title and a scene, what it may cost or give, and a person, " +
    "item or note that comes with it. Tell it as a scene. Make anything of it real only with the tools you have " +
    "(introduce a person, hand over an item or coins, change hit points); its effects are proposals that you may " +
    "soften or leave out, as a Dungeon Master would. Call it once per reply, and not in a fight.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["activity"],
    properties: {
      activity: {
        type: "string",
        enum: DOWNTIME_ACTIVITIES.map((a) => a.key),
        description: `What the party spends the time on: ${DOWNTIME_ACTIVITIES.map((a) => `${a.key} (${a.title})`).join(", ")}.`,
      },
    },
  },
};

export type ParsedDowntime = { ok: true; activity: string } | { ok: false; error: string };

export function parseDowntime(input: Record<string, unknown>): ParsedDowntime {
  const key = input.activity;
  if (typeof key !== "string" || getDowntimeActivity(key) === null) {
    return { ok: false, error: `activity must be one of ${DOWNTIME_ACTIVITIES.map((a) => a.key).join(", ")}.` };
  }
  return { ok: true, activity: key };
}

/** A prepped back with the name of what it rewards, read by the caller; null when the row cannot be read. */
export interface PreppedBack {
  back: DowntimeDeckBack;
  rewardName: string | null;
}

function coinsText(coins: Record<string, number>): string {
  return Object.entries(coins).filter(([, n]) => n > 0).map(([unit, n]) => `${n} ${unit}`).join(", ");
}

/** One proposed effect, in words. */
export function effectText(effect: DowntimeEffect): string {
  const note = effect.note === null ? "" : ` (${effect.note})`;
  switch (effect.kind) {
    case "gold": {
      const parts = [
        coinsText(effect.gain) === "" ? null : `the character gains ${coinsText(effect.gain)}`,
        coinsText(effect.spend) === "" ? null : `the character pays ${coinsText(effect.spend)}`,
      ].filter((p) => p !== null);
      return `${parts.join(" and ")}${note}`;
    }
    case "hp":
      return `${effect.delta >= 0 ? `the character recovers ${effect.delta}` : `the character loses ${-effect.delta}`} hit points${note}`;
    case "condition":
      return `the character is ${effect.condition}${note}`;
    case "item":
      return `${effect.qty} of an item of the campaign (id ${effect.item_id}) comes to the character${note}`;
  }
}

function seedText(seed: DowntimeSeed): string[] {
  const lines = [`Card: "${seed.title}"`, `Scene: ${seed.vignette}`];
  if (seed.proposedEffects.length > 0) {
    lines.push(`Proposed effects, yours to soften or leave out: ${seed.proposedEffects.map(effectText).join("; ")}.`);
  }
  const { reward } = seed;
  if (reward.kind === "npc") {
    const { name, race, occupation, personality } = reward.npc;
    lines.push(`Comes with a person: ${name}, ${[race, occupation].filter((p) => p !== null && p !== "").join(", ")}. ${personality ?? ""}`.trim());
    lines.push("They are new to the campaign: bring them in with introduce, in your own words, when they appear in the scene.");
  } else if (reward.kind === "item") {
    lines.push(`Comes with an item: ${reward.item.name}. ${reward.item.description ?? ""}`.trim());
    lines.push("Hand it over with hand_over only if the scene gives it, in your own words.");
  } else {
    lines.push(`Comes with a note the character finds or learns: ${reward.note.title}. ${reward.note.body}`);
  }
  return lines;
}

function backText(prepped: PreppedBack): string[] {
  const { back, rewardName } = prepped;
  const what = rewardName === null ? `a ${back.reward_type} (id ${back.reward_id}, whose name could not be read)` : `${rewardName}, a ${back.reward_type} of this campaign (id ${back.reward_id})`;
  return [
    "The Dungeon Master prepared this card for the activity.",
    `It brings in ${what}. There is no scene written for it: make one that brings it to the party.`,
  ];
}

export interface DowntimeDraw {
  answer: { content: string; isError: boolean };
  /** The prepped back the draw dealt, when it was one; the caller consumes it once the turn is kept. */
  back: DowntimeDeckBack | null;
}

/**
 * What the narrator is told after it decided something happens. `roll(max)` answers a whole number from 1 to max:
 * the die behind the screen, turned into the deck's own `rng` in [0, 1).
 */
export function drawDowntime(activity: string, backs: readonly PreppedBack[], roll: (max: number) => number): DowntimeDraw {
  const found = getDowntimeActivity(activity);
  if (found === null) return { answer: { content: `No activity has the key ${activity}.`, isError: true }, back: null };
  const resolution = 1_000_000;
  const drawn = drawFromDeck(activity, backs.map((b) => b.back), DOWNTIME_SEEDS, () => (Math.min(resolution, Math.max(1, Math.trunc(roll(resolution)))) - 1) / resolution);
  if (drawn === null) {
    return { answer: { content: `The deck has no card for ${found.title}. Go on as you see fit.`, isError: true }, back: null };
  }
  const lines = drawn.source === "seed"
    ? seedText(drawn.seed)
    : backText(backs.find((b) => b.back.id === drawn.back.id) ?? { back: drawn.back, rewardName: null });
  const head = `Downtime, ${found.title}: something happens.`;
  const how = "Tell it as a scene. It is real only as far as your tools make it so; its effects are proposals, yours to soften or skip.";
  return { answer: { content: [head, ...lines, how].join("\n"), isError: false }, back: drawn.source === "prepped" ? drawn.back : null };
}
