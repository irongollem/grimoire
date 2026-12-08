// Days passing at the AI table (#1222, story 4's open half, for the table).
//
// A journey takes days, and so do a long wait and a week of mending: the campaign's own date has to move with the
// story, or the calendar, the weather and everything due on a day stand still while the party crosses a country.
// The narrator says how many whole days passed; the page moves the date, because the campaign's calendar (its
// months, its leap days, a setting's own reckoning) lives with the app, and the date is the campaign owner's own
// row to write. Like a ruling on the board, it is carried out once the turn is kept.
//
// Pure: no I/O.

import type { AgentTool } from "./types.ts";

export const PASS_DAYS_TOOL_NAME = "pass_days";
/** Two months in one reply is a long campaign's skip; more than that is a mistake or a different story. */
export const MAX_DAYS_PASSED = 60;

export const PASS_DAYS_TOOL: AgentTool = {
  name: PASS_DAYS_TOOL_NAME,
  description:
    "Moves the campaign's date on by whole days, when the story did: a journey (give the days on the calendar that " +
    "travel answered), a long wait, days of rest or work. Call it once, with the total, in the reply that tells " +
    "those days. Not for hours, a night's sleep in the same place, or anything inside a fight. Set on_the_road when " +
    "the days were days of travel: in a campaign that counts food, the character's rations for those days are then " +
    "eaten by the table, and only days on the road eat any.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["days"],
    properties: {
      days: { type: "integer", minimum: 1, maximum: MAX_DAYS_PASSED, description: "Whole days that passed." },
      on_the_road: { type: "boolean", description: "True when these days were days of travel (a journey the travel tool answered). Leave it out for days in a town, a wait or a rest." },
    },
  },
};

export type ParsedDays = { ok: true; days: number } | { ok: false; error: string };
export type ParsedPassedDays = { ok: true; days: number; onTheRoad: boolean } | { ok: false; error: string };

export function parsePassDays(input: Record<string, unknown>): ParsedPassedDays {
  const days = input.days;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > MAX_DAYS_PASSED) {
    return { ok: false, error: `days must be a whole number from 1 to ${MAX_DAYS_PASSED}.` };
  }
  const road = input.on_the_road;
  if (road !== undefined && typeof road !== "boolean") return { ok: false, error: "on_the_road must be true or false." };
  return { ok: true, days, onTheRoad: road === true };
}

export function passedText(days: number): string {
  return `${days} ${days === 1 ? "day passes" : "days pass"}. The campaign's date moves on with ${days === 1 ? "it" : "them"} when this reply is kept.`;
}

export const TAKE_DAYS_BACK_TOOL_NAME = "take_days_back";

/**
 * The other direction, for a correction only ("that's not what happened"): the date only ever moves on through
 * `pass_days`, so a player who says the days never passed would otherwise keep them. Carried out when the turn is kept.
 */
export const TAKE_DAYS_BACK_TOOL: AgentTool = {
  name: TAKE_DAYS_BACK_TOOL_NAME,
  description:
    "Puts the campaign's date back by whole days, only when the player's correction means days the story told did " +
    "not pass (\"we never spent three days in the swamp\"). Call it once, with the total. Not for anything the " +
    "correction leaves standing, and never in the same reply as pass_days.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["days"],
    properties: {
      days: { type: "integer", minimum: 1, maximum: MAX_DAYS_PASSED, description: "Whole days that did not pass." },
    },
  },
};

export function parseTakeDaysBack(input: Record<string, unknown>): ParsedDays {
  const days = input.days;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > MAX_DAYS_PASSED) {
    return { ok: false, error: `days must be a whole number from 1 to ${MAX_DAYS_PASSED}.` };
  }
  return { ok: true, days };
}

export function takenBackText(days: number): string {
  return `${days} ${days === 1 ? "day is" : "days are"} taken back. The campaign's date moves back with ${days === 1 ? "it" : "them"} when this reply is kept.`;
}
