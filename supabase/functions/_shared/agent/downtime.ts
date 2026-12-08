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
import type { DowntimeDeckBack, DowntimeEffect, DowntimeSeed, DowntimeSeedItem } from "../../../../src/types/downtime.types.ts";
import { isUuid } from "../../../../src/lib/library/contentIdentity.ts";
import { splitItemRef } from "../../../../src/lib/itemRef.ts";
import type { ItemRef } from "./hands.ts";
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
    "(introduce a person, pay or gain coins, change hit points); an item that comes with the card goes into the " +
    "character's pack by itself when the turn is kept, so tell how they come by it and do not give it again. Its effects are proposals that you may " +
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

/**
 * The item a card brings, put in the played character's pack when the turn is kept (`keepTurn.ts`), as the DM's own
 * resolve mints a seed's reward: a seed's item is made the campaign's own first; a prepped card's item is one the
 * campaign or the library already holds. Never taken by name, so it keeps what it is.
 */
export type DowntimeGift =
  | { kind: "seed"; item: DowntimeSeedItem }
  | { kind: "held"; name: string; ref: ItemRef };

/** The item a prepped back rewards, as a reference to it: a campaign item's id, or a library entry on its base. */
export function heldRef(rewardId: string): ItemRef {
  if (isUuid(rewardId)) return { itemId: rewardId, libraryItemId: null, baseLibraryItemId: null };
  const { entryId, baseId } = splitItemRef(rewardId);
  return { itemId: null, libraryItemId: entryId, baseLibraryItemId: baseId };
}

const GIVEN = "It goes into the character's pack with the card when the turn is kept: tell how they come by it, and do not give it again with take or hand_over.";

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
    lines.push(GIVEN);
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
    ...(back.reward_type === "item" && rewardName !== null ? [GIVEN] : []),
  ];
}

/** What a seed's card puts in the pack: its item, when it comes with one. */
function seedGift(seed: DowntimeSeed): DowntimeGift | null {
  return seed.reward.kind === "item" ? { kind: "seed", item: seed.reward.item } : null;
}

/** What a prepped card puts in the pack: its item, when its name could be read (an unnamed one is not handed out). */
function backGift({ back, rewardName }: PreppedBack): DowntimeGift | null {
  return back.reward_type === "item" && rewardName !== null ? { kind: "held", name: rewardName, ref: heldRef(back.reward_id) } : null;
}

export interface DowntimeDraw {
  answer: { content: string; isError: boolean };
  /** The prepped back the draw dealt, when it was one; the caller consumes it once the turn is kept. */
  back: DowntimeDeckBack | null;
  /** The item the card brings, put in the pack once the turn is kept. */
  gift: DowntimeGift | null;
}

/**
 * What the narrator is told after it decided something happens. `roll(max)` answers a whole number from 1 to max:
 * the die behind the screen, turned into the deck's own `rng` in [0, 1).
 */
export function drawDowntime(activity: string, backs: readonly PreppedBack[], roll: (max: number) => number): DowntimeDraw {
  const found = getDowntimeActivity(activity);
  if (found === null) return { answer: { content: `No activity has the key ${activity}.`, isError: true }, back: null, gift: null };
  const resolution = 1_000_000;
  const drawn = drawFromDeck(activity, backs.map((b) => b.back), DOWNTIME_SEEDS, () => (Math.min(resolution, Math.max(1, Math.trunc(roll(resolution)))) - 1) / resolution);
  if (drawn === null) {
    return { answer: { content: `The deck has no card for ${found.title}. Go on as you see fit.`, isError: true }, back: null, gift: null };
  }
  const head = `Downtime, ${found.title}: something happens.`;
  const how = "Tell it as a scene. It is real only as far as your tools make it so; its effects are proposals, yours to soften or skip.";
  const told = (lines: string[]) => ({ content: [head, ...lines, how].join("\n"), isError: false });
  if (drawn.source === "seed") return { answer: told(seedText(drawn.seed)), back: null, gift: seedGift(drawn.seed) };
  const prepped = backs.find((b) => b.back.id === drawn.back.id) ?? { back: drawn.back, rewardName: null };
  return { answer: told(backText(prepped)), back: drawn.back, gift: backGift(prepped) };
}
