// Who is in the room with the party, as data (#1419, story 2). A recorded character's place is `npcs.location_id`,
// and this is the narrator's tool for changing it: someone walks in (`arrive`) or goes out (`leave`). The write is
// made at once, as the move of the party is, because it is a fact of the campaign and not of the turn's save; who
// hears a line is then read from it by the server (`speak.ts`), never listed by the narrator. Pure: reads and writes
// come in through `deps`.

import { pickRecorded } from "./speak.ts";
import type { SceneView } from "./scene.ts";
import { UUID_RE } from "./parse.ts";
import type { AgentTool, ToolAnswer } from "./types.ts";

export const HERE_TOOL_NAME = "here";
/** Each list holds at most this many: a crowd is a few lines of narration, not a roll call. */
export const HERE_MAX = 8;
const NAME_MAX = 120;

export const HERE_TOOL: AgentTool = {
  name: HERE_TOOL_NAME,
  description:
    "Says who comes into the room the party is in, and who leaves it. Call it BEFORE someone with a record walks in or " +
    "goes out, so they are there to hear and to speak: a character who is not here cannot speak (speak refuses them). " +
    "The party's own members move with go_to, not with this. Written at once; the answer is who is here now.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      arrive: {
        type: "array",
        maxItems: HERE_MAX,
        items: { type: "string" },
        description: "People with a record who come into the room: the name the party knows them by, or their id.",
      },
      leave: {
        type: "array",
        maxItems: HERE_MAX,
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            who: { type: "string", description: "The person leaving: their name, or their id." },
            to: { type: "string", description: "The id of the place they go to, when the story says where. Left out, they go out to the place this one is inside of." },
          },
          required: ["who"],
        },
        description: "People with a record who go out of the room.",
      },
    },
  },
};

export interface HereInput {
  arrive: string[];
  leave: Array<{ who: string; to: string | null }>;
}

function text(v: unknown, label: string): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof v !== "string" || v.trim() === "") return { ok: false, error: `${label} must be a name or an id.` };
  const t = v.trim();
  if (t.length > NAME_MAX) return { ok: false, error: `${label} is too long: at most ${NAME_MAX} characters.` };
  return { ok: true, value: t };
}

export function parseHereInput(input: Record<string, unknown>): { ok: true; value: HereInput } | { ok: false; error: string } {
  const arriveRaw = input.arrive;
  const leaveRaw = input.leave;
  if (arriveRaw !== undefined && !Array.isArray(arriveRaw)) return { ok: false, error: "arrive must be a list of names or ids." };
  if (leaveRaw !== undefined && !Array.isArray(leaveRaw)) return { ok: false, error: "leave must be a list of { who, to }." };
  const arriving = arriveRaw ?? [];
  const leaving = leaveRaw ?? [];
  if (arriving.length > HERE_MAX || leaving.length > HERE_MAX) return { ok: false, error: `At most ${HERE_MAX} people in each list.` };
  if (arriving.length === 0 && leaving.length === 0) return { ok: false, error: "Say who arrives or who leaves." };
  const arrive: string[] = [];
  for (const entry of arriving) {
    const t = text(entry, "An arrive entry");
    if (!t.ok) return t;
    arrive.push(t.value);
  }
  const leave: HereInput["leave"] = [];
  for (const entry of leaving) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return { ok: false, error: "A leave entry must be { who, to }." };
    const e = entry as Record<string, unknown>;
    const who = text(e.who, "who");
    if (!who.ok) return who;
    let to: string | null = null;
    if (e.to !== undefined) {
      const t = text(e.to, "to");
      if (!t.ok) return t;
      if (!UUID_RE.test(t.value)) return { ok: false, error: "to must be the id of a place of this campaign." };
      to = t.value;
    }
    leave.push({ who: who.value, to });
  }
  return { ok: true, value: { arrive, leave } };
}

export interface HereToolDeps {
  campaignId: string;
  /** Where the party stands now, after any move this turn; null when it has no place. */
  place(): string | null;
  loadScene(campaignId: string, locationId: string): Promise<SceneView | null>;
  /** Characters of this campaign whose shown name might be this one; the match itself is `pickRecorded`. */
  findRecorded(name: string): Promise<Array<{ id: string; shownName: string }>>;
  /** A recorded character by id, null when it is not one of this campaign's (nor the played character). */
  recordedById(id: string): Promise<{ id: string; shownName: string } | null>;
  /** The party's own: the played character's id and the companions', and every name they go by. They move with go_to. */
  party: { ids: ReadonlySet<string>; names: readonly string[] };
  /** Writes `npcs.location_id` (null: nowhere) for these characters of the campaign, at once. Throws when it could not. */
  moveCharacters(campaignId: string, locationId: string | null, characterIds: string[]): Promise<void>;
}

const norm = (s: string): string => s.trim().toLowerCase();

const refuse = (content: string): ToolAnswer => ({ content, isError: true });

/** The `here` tool bound to one conversation. Every refusal is made before any write, so a refused call changes nothing. */
export function makeHereTool(deps: HereToolDeps): { tool: AgentTool; call: (input: Record<string, unknown>) => Promise<ToolAnswer> } {
  async function resolve(given: string): Promise<{ id: string; shownName: string } | ToolAnswer> {
    if (deps.party.ids.has(given.toLowerCase()) || deps.party.names.some((n) => norm(n) === norm(given))) {
      return refuse(`${given} is one of the party: they move with go_to (its \`with\` list), not with here.`);
    }
    let found: { id: string; shownName: string } | null;
    if (UUID_RE.test(given)) {
      found = await deps.recordedById(given.toLowerCase());
    } else {
      found = pickRecorded(given, await deps.findRecorded(given));
    }
    if (found === null) return refuse(`No character with a record is named "${given}". Nothing has changed. Give a name as the party knows them, or an id from the scene or from search.`);
    return found;
  }

  return {
    tool: HERE_TOOL,
    call: async (input) => {
      const parsed = parseHereInput(input);
      if (!parsed.ok) return refuse(parsed.error);
      const place = deps.place();
      if (place === null) return refuse("The party has no place yet, so nobody can come or go. Move the party with go_to first.");
      const scene = await deps.loadScene(deps.campaignId, place);
      if (scene === null) return refuse("The party's place could not be read just now, so nobody came or went.");

      const arriving: Array<{ id: string; shownName: string }> = [];
      for (const name of parsed.value.arrive) {
        const r = await resolve(name);
        if ("isError" in r) return r;
        arriving.push(r);
      }
      const leaving: Array<{ id: string; shownName: string; to: string | null; toName: string | null }> = [];
      for (const entry of parsed.value.leave) {
        const r = await resolve(entry.who);
        if ("isError" in r) return r;
        let to: string | null = scene.withinId;
        let toName: string | null = scene.within;
        if (entry.to !== null) {
          const target = await deps.loadScene(deps.campaignId, entry.to);
          if (target === null) return refuse("That place is not in this campaign, so nobody came or went. Nothing has changed.");
          to = target.id;
          toName = target.name;
        }
        leaving.push({ ...r, to, toName });
      }

      try {
        // Out before in, so a character named in both ends up in the room.
        const byPlace = new Map<string | null, string[]>();
        for (const l of leaving) byPlace.set(l.to, [...(byPlace.get(l.to) ?? []), l.id]);
        for (const [to, ids] of byPlace) await deps.moveCharacters(deps.campaignId, to, [...new Set(ids)]);
        if (arriving.length > 0) await deps.moveCharacters(deps.campaignId, place, [...new Set(arriving.map((a) => a.id))]);
      } catch (error) {
        console.error("agent-turn: moving characters failed:", error);
        return refuse("They could not be moved just now. Try again.");
      }

      // Re-read, so the answer is who is really here and not who the call meant.
      const now = await deps.loadScene(deps.campaignId, place);
      return {
        content: JSON.stringify({
          arrived: arriving.map((a) => a.shownName),
          left: leaving.map((l) => ({ who: l.shownName, to: l.toName })),
          here_now: (now ?? scene).characters.map((c) => ({ id: c.id, name: c.name })),
        }),
        isError: false,
      };
    },
  };
}
