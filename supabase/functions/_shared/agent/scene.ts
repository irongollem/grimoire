// Where the party is, in a conversation with the AI table (#1021). Pure: no I/O.
//
// The narrator used to find out the place and who was in it by looking it up, one model call at a time (seen live:
// seven calls and 14 seconds for one question, five of them lookups). Now the conversation keeps the place, the
// server reads it and its people at the start of every turn, and the narrator is handed them in the system text.
// `go_to` is how the narrator moves the party.

import type { AgentTool, ToolAnswer } from "./types.ts";
import { UUID_RE } from "./parse.ts";
import { isLocationType, LOCATION_TYPE_TIER } from "../../../../src/lib/locations/tiers.ts";

/** What the narrator is told about the place. The caller's loader cuts `description` to plain text. */
export interface SceneView {
  id: string;
  name: string;
  kind: string | null;
  description: string;
  /** The name of the place this one is inside of. */
  within: string | null;
  /** That place's id: the way out of here. Null at the top of the world. */
  withinId: string | null;
  /** The other places inside the same one: the rooms beside this room. */
  beside: { id: string; name: string }[];
  /** The places inside this one: where the party can go next. */
  places: { id: string; name: string }[];
  /** The people here, by the name the party would know them by (a disguise, not the true name). */
  characters: { id: string; name: string; occupation: string | null }[];
  /** Whether the place, or a place above it, has a map (a picture, a drawing or a blank grid): then `make_map` is not offered. */
  hasMap: boolean;
}

/** A scene that fills the system text on every turn costs on every turn, so each part has a ceiling. */
export const DESCRIPTION_MAX = 1200;
export const PLACES_MAX = 20;
export const CHARACTERS_MAX = 20;
export const BESIDE_MAX = 12;

/** A scene as the narrator reads it, plus how many of each list were cut so it knows to look the rest up. */
export interface TrimmedScene extends SceneView {
  moreBeside: number;
  morePlaces: number;
  moreCharacters: number;
}

export function trimScene(view: SceneView): TrimmedScene {
  const description = view.description.length > DESCRIPTION_MAX
    ? `${view.description.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…`
    : view.description;
  return {
    ...view,
    description,
    beside: view.beside.slice(0, BESIDE_MAX),
    moreBeside: Math.max(0, view.beside.length - BESIDE_MAX),
    places: view.places.slice(0, PLACES_MAX),
    characters: view.characters.slice(0, CHARACTERS_MAX),
    morePlaces: Math.max(0, view.places.length - PLACES_MAX),
    moreCharacters: Math.max(0, view.characters.length - CHARACTERS_MAX),
  };
}


export const GO_TO_TOOL: AgentTool = {
  name: "go_to",
  description:
    "Moves the party to a place of this campaign. Call it whenever the party arrives somewhere else, with the id of " +
    "the place (find it with search, or take it from the places listed under \"Where the party is\"). The answer is " +
    "the new place and who is there, so you do not need to look them up.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      location_id: { type: "string", description: "The id of the place the party arrives at." },
      with: {
        type: "array",
        maxItems: 8,
        items: { type: "string" },
        description: "The ids of the characters who come along with the party. Everyone else stays where they were.",
      },
    },
    required: ["location_id"],
  },
};

export function parseGoToInput(
  input: Record<string, unknown>,
): { ok: true; locationId: string; companions: string[] } | { ok: false; error: string } {
  const id = input.location_id;
  if (typeof id !== "string" || id.trim() === "") return { ok: false, error: "location_id is required: the id of the place the party goes to." };
  const trimmed = id.trim();
  if (!UUID_RE.test(trimmed)) return { ok: false, error: "location_id must be the uuid of a place. Search for the place to find its id." };
  const along = input.with;
  if (along !== undefined && (!Array.isArray(along) || along.length > 8 || along.some((id) => typeof id !== "string" || !UUID_RE.test(id.trim())))) {
    return { ok: false, error: "with must be a list of at most 8 character ids: the people who come along." };
  }
  const companions = along === undefined ? [] : [...new Set((along as string[]).map((id) => id.trim().toLowerCase()))];
  return { ok: true, locationId: trimmed, companions };
}

const HEADING = "## Where the party is";

/** Said only where there is no map, so the narrator knows `make_map` exists for this place. */
export const NO_MAP_LINE = "This place has no map yet; make_map can draw one when the party explores it.";

/**
 * What an empty place says. "Nobody with a record is here" read as "nobody is here" to Haiku 5.5, which then narrated
 * an empty room with the whole party standing in it (3 Dec 2026 trial): the party is in its own section, so this line
 * must not seem to contradict it.
 */
export const NONE_OF_ITS_PEOPLE = "None of this place's own people are here. That says nothing of the party, who are with the player's character.";

/** The block of the system text that says where the party is. */
export function sceneSection(scene: TrimmedScene | null): string {
  if (!scene) {
    return `${HEADING}\n\nThe party has no place yet. Find where the story starts, then call go_to with that place's id.`;
  }
  const lines: string[] = [HEADING, "", `${scene.name}${scene.kind ? ` (${scene.kind})` : ""}, id ${scene.id}`];
  if (scene.within) lines.push(scene.withinId ? `Inside: ${scene.within}, id ${scene.withinId}` : `Inside: ${scene.within}`);
  if (scene.description) lines.push("", scene.description);

  lines.push("");
  if (scene.characters.length === 0 && scene.moreCharacters === 0) {
    lines.push(NONE_OF_ITS_PEOPLE);
  } else {
    lines.push("Characters here (speaker_id is the id):");
    for (const c of scene.characters) lines.push(`- ${c.name}${c.occupation ? `, ${c.occupation}` : ""}, id ${c.id}`);
    if (scene.moreCharacters > 0) lines.push(`- and ${scene.moreCharacters} more: search for them when they matter.`);
  }

  if (scene.places.length > 0 || scene.morePlaces > 0) {
    lines.push("", "Places inside this one:");
    for (const p of scene.places) lines.push(`- ${p.name}, id ${p.id}`);
    if (scene.morePlaces > 0) lines.push(`- and ${scene.morePlaces} more: search for them when they matter.`);
  }

  if (scene.beside.length > 0 || scene.moreBeside > 0) {
    lines.push("", `Places beside this one${scene.within ? `, also inside ${scene.within}` : ""}:`);
    for (const p of scene.beside) lines.push(`- ${p.name}, id ${p.id}`);
    if (scene.moreBeside > 0) lines.push(`- and ${scene.moreBeside} more: search for them when they matter.`);
  }

  // A place with nothing inside it once read as a room with no door: the narrator told a player who said "I leave
  // the room" that there was no exit listed, and kept them there.
  if (scene.withinId) {
    lines.push(
      "",
      `The party can always leave: out of here is ${scene.within}, and the places beside this one are reached through it. ` +
        `A player who only leaves, without saying where to, goes out to ${scene.within}; a room beside this one is entered only when they name it. ` +
        "These lists are where things are, not which doors exist. Only something in the story (a locked door, a guard, a collapse) keeps the party in.",
    );
  }

  if (!scene.hasMap) lines.push("", NO_MAP_LINE);

  lines.push(
    "",
    "Everything about this place and these people that an ordinary turn needs is here. Do not look them up again.",
  );
  return lines.join("\n");
}

/** What `go_to` answers: the same information as the section, compact, so the narrator has the new place this turn. */
export function sceneResult(scene: TrimmedScene): string {
  return JSON.stringify({
    moved_to: { id: scene.id, name: scene.name, kind: scene.kind, within: scene.within, within_id: scene.withinId ?? undefined, description: scene.description },
    places_beside: scene.beside.length > 0 ? scene.beside : undefined,
    characters_here: scene.characters,
    more_characters: scene.moreCharacters > 0 ? scene.moreCharacters : undefined,
    none_of_its_people_here: scene.characters.length === 0 && scene.moreCharacters === 0 ? true : undefined,
    places_inside: scene.places,
    more_places: scene.morePlaces > 0 ? scene.morePlaces : undefined,
  });
}

export interface SceneToolDeps {
  campaignId: string;
  /** The place in this campaign, or null when it is not one: the model can name any id it has seen. */
  loadScene(campaignId: string, locationId: string): Promise<SceneView | null>;
  /**
   * The party arrives: the campaign's place is written at once (the one fact of where the party stands), then the
   * room is revealed and the party seated on its map. False when the campaign's place could not be written, and then
   * nobody moved. A reveal or a seat that fails is the caller's to log; it never undoes the move. `companions` are the
   * characters who came along: they are placed in the new place with the move.
   */
  arrive(scene: SceneView, companions: string[]): Promise<boolean>;
  /** The party arrived; `companions` are the characters who came along. */
  onMove(place: { id: string; name: string }, companions: string[]): void;
}

/** Types too wide to stand in: the party is always in a building, a room or a spot, never "in a city". */
export function tooWideToStand(kind: string | null): boolean {
  if (kind === null || !isLocationType(kind)) return false;
  const tier = LOCATION_TYPE_TIER[kind];
  if (tier === "settlement" || tier === "district" || tier === "cosmic") return true;
  return tier === "land" && kind !== "wilderness";
}

/**
 * Whether the party's own spot may be given a map: a site or an interior, or a place of no particular type. A city, a
 * region or a wilderness never is: a map belongs to the building or room the party stands in.
 */
export function mapsHere(kind: string | null): boolean {
  if (kind === null || !isLocationType(kind)) return true;
  const tier = LOCATION_TYPE_TIER[kind];
  return tier === "site" || tier === "interior" || tier === null;
}

/**
 * The `go_to` tool bound to one conversation. The campaign is the conversation's, never whatever the model writes:
 * a `campaign_id` in the input is not even read.
 */
export function makeSceneTool(deps: SceneToolDeps): { tool: AgentTool; call: (input: Record<string, unknown>) => Promise<ToolAnswer> } {
  return {
    tool: GO_TO_TOOL,
    call: async (input) => {
      const parsed = parseGoToInput(input);
      if (!parsed.ok) return { content: parsed.error, isError: true };
      // The write happens now, not with the turn's save: a move that was made stays made even when the turn fails
      // later, because the party did arrive and the next turn must not start from the old place.
      const scene = await deps.loadScene(deps.campaignId, parsed.locationId);
      if (!scene) return { content: "That place is not in this campaign, so the party did not move.", isError: true };
      // Refused only when there is somewhere finer to stand: a city with no place of its own on record is where the party
      // is, or a journey to it could never end. The places inside are named in the refusal, so the narrator picks one in
      // the same step instead of looking them up (a journey ends with a go_to to its destination, often a town).
      if (tooWideToStand(scene.kind) && scene.places.length > 0) {
        const inside = scene.places.slice(0, PLACES_MAX).map((place) => `${place.name} (${place.id})`).join(", ");
        return {
          content: `${scene.name} is a ${scene.kind}, too wide to stand in. Move the party to the building, room or spot inside it where they are: ${inside}.`,
          isError: true,
        };
      }
      if (!(await deps.arrive(scene, parsed.companions))) return { content: "The party could not be moved there just now, so they did not move.", isError: true };
      deps.onMove({ id: scene.id, name: scene.name }, parsed.companions);
      return { content: sceneResult(trimScene(scene)), isError: false };
    },
  };
}
