// What a character knows about work for the party (#1419 story 4a). Until now a character's call held its profile, its
// memories and what it heard, and nothing about the quests it gives or the talk going round its place: seen live, the
// party sat in the inn for many turns and Floss pointed them to "the rim towns", a place the campaign does not have.
//
// Two sections, both told to a recorded character in its own call and to nobody else:
//   - "Work you can offer": the quests whose giver this character is, still open.
//   - "Talk you have heard": a rumour about a quest nobody has taken up, which any character at the quest's place or
//     under it may pass on (a quest many people could start: "kill the rats, from anyone annoyed by them").
// Pure: the rows are read by `agent-turn/leadsIo.ts`.

/** Quests a character is told it can offer. A character that gives more than this is not a person but a noticeboard. */
export const MAX_OFFERED = 5;
/** Rumours a character has heard. Talk is cheap, so fewer than work. */
export const MAX_RUMOURS = 3;
/** How far up the place tree a character's place is walked, as other place walks are. */
export const PLACE_STEPS = 6;

/** A quest that is not completed or failed, as the leads read it. */
export interface OpenQuest {
  id: string;
  title: string;
  summary: string | null;
  giverId: string | null;
  locationId: string | null;
  entryBeatId: string | null;
}

/** The place and the places above it, up to PLACE_STEPS: a quest at any of them is "at or over" the character. */
export function placeAndAbove(placeId: string | null, parentOf: ReadonlyMap<string, string | null>): Set<string> {
  const chain = new Set<string>();
  let at = placeId;
  for (let step = 0; at !== null && step <= PLACE_STEPS && !chain.has(at); step++) {
    chain.add(at);
    at = parentOf.get(at) ?? null;
  }
  return chain;
}

/** The quests this character gives, oldest first as read, capped. */
export function offeredBy(characterId: string, quests: readonly OpenQuest[]): OpenQuest[] {
  return quests.filter((q) => q.giverId === characterId).slice(0, MAX_OFFERED);
}

/**
 * The quests whose rumour this character may have heard, before the beats are read: not in play, with a place the
 * character is at or under, and not its own to give (those are listed as work).
 */
export function rumourCandidates(input: {
  characterId: string;
  quests: readonly OpenQuest[];
  inPlay: ReadonlySet<string>;
  /** The character's place and the places above it (`placeAndAbove`). */
  here: ReadonlySet<string>;
}): OpenQuest[] {
  return input.quests.filter(
    (q) =>
      q.entryBeatId !== null &&
      q.locationId !== null &&
      input.here.has(q.locationId) &&
      !input.inPlay.has(q.id) &&
      q.giverId !== input.characterId,
  );
}

/**
 * What the character has heard: the `rumor_text` of each candidate's entry beat, and only that (`rumourTexts` holds
 * the beats that are rumoured, by id, with their words). A beat with no words of its own passes on nothing.
 */
export function rumoursHeard(candidates: readonly OpenQuest[], rumourTexts: ReadonlyMap<string, string>): string[] {
  const heard: string[] = [];
  for (const q of candidates) {
    const text = q.entryBeatId === null ? undefined : rumourTexts.get(q.entryBeatId)?.trim();
    if (text) heard.push(text);
    if (heard.length >= MAX_RUMOURS) break;
  }
  return heard;
}

/** The two sections as one block of the character's call; "" when there is nothing to tell. */
export function leadsSection(input: { offered: readonly (OpenQuest & { takenUp: boolean })[]; rumours: readonly string[] }): string {
  const parts: string[] = [];
  if (input.offered.length > 0) {
    const items = input.offered.map((q) => {
      const about = q.summary !== null && q.summary.trim() !== "" ? `: ${q.summary.trim()}` : "";
      return `- ${q.title.trim()}${about}${q.takenUp ? " (the party has already taken this up)" : ""}`;
    });
    parts.push(
      `Work you can offer:\nYou can offer this work to the party when it fits the conversation; offer it in your own words.\n${items.join("\n")}`,
    );
  }
  if (input.rumours.length > 0) {
    parts.push(
      `Talk you have heard:\nThis is what people are saying. You may pass it on when it fits, as talk you have heard and not as something you know to be true.\n${input.rumours.map((r) => `- ${r}`).join("\n")}`,
    );
  }
  return parts.join("\n\n");
}
