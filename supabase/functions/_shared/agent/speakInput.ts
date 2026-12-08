// The two tools a character's turn goes through at the AI-run table (#1021), and the checks on what the narrator
// hands them. Split from speak.ts, which holds what a character hears and the character's own call. Pure.

import type { AgentTool } from "./types.ts";
import type { Parsed } from "./parse.ts";
import { UUID_RE } from "./parse.ts";

const MANNER_MAX = 200;
const HAPPENING_MAX = 600;
const WHAT_MAX = 300;
const PLAYER_SAID_MAX = 400;
const NAME_MAX = 120;
const LIST_MAX = 12;
const VIA_MAX = 80;
/** What the narrator hands a character to know: a fact or two, never a speech. */
export const TEACH_MAX = 300;

/** How loud something is said decides who hears it, as at a table. */
export const VOLUMES = ["whisper", "normal", "shout"] as const;
export type Volume = (typeof VOLUMES)[number];

const SPEAKER_PROPERTIES = {
  speaker_id: {
    type: "string",
    description: "Only to tell apart two characters with the same name: the id of the one who speaks. Otherwise give speaker_name. Never both.",
  },
  speaker_name: {
    type: "string",
    description: "Who speaks, by name: a character with a record is found by the name the party knows them by (\"Floss\"), and someone with no record is named as they are seen (\"The sweeper\"). Use this or speaker_id, never both.",
  },
} as const;

export const SPEAK_TOOL: AgentTool = {
  name: "speak",
  description:
    "Gives a character its turn. The character decides for itself what it says AND what it does, knowing only its " +
    "own record and what happened in front of it. Never write a character's words or deeds yourself. When it should know " +
    "something its record lacks, give that as `teach` and never as words for it to say: it then says it in its own words. " +
    "What it does is an attempt: you judge afterwards what comes of it. Put in `happening` only " +
    "what this character can perceive right now, including what was just said to them, and never their own memories, " +
    "anything from DM notes or another character's secrets.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      ...SPEAKER_PROPERTIES,
      manner: {
        type: "string",
        maxLength: MANNER_MAX,
        description: "How someone WITHOUT a record talks. Not allowed with speaker_id: a recorded character's voice comes from its record.",
      },
      happening: {
        type: "string",
        maxLength: HAPPENING_MAX,
        description:
          "What this character's senses take in right now: what was just said and done in front of them, and how it came across. " +
          "Never what they remember, know, feel or want: their own record holds that.",
      },
      volume: {
        type: "string",
        enum: [...VOLUMES],
        description:
          "How loudly the character answers. normal (the default): everyone present hears. whisper: only those in " +
          "whispered_to hear the words; the others present only see that something was whispered. shout: those in " +
          "also_heard_by hear it too.",
      },
      whispered_to: {
        type: "array",
        maxItems: LIST_MAX,
        items: { type: "string" },
        description: "With volume whisper: the characters close enough to hear the words (speaker_id or name).",
      },
      also_heard_by: {
        type: "array",
        maxItems: LIST_MAX,
        items: { type: "string" },
        description:
          "Characters who are NOT in the room and hear this anyway: a shout carrying to the next room, or a magical " +
          "device. Allowed only with volume shout, or with `via` naming the device.",
      },
      via: {
        type: "string",
        maxLength: VIA_MAX,
        description: "The device or magic that carries the words to also_heard_by, for example \"a sending stone\".",
      },
      player_volume: {
        type: "string",
        enum: [...VOLUMES],
        description:
          "How loudly the player's character said player_said. whisper: only this character heard the words. " +
          "shout: also_heard_by heard them too.",
      },
      teach: {
        type: "string",
        maxLength: TEACH_MAX,
        description:
          "Only with a character that has a record. What you hand this character to know: a fact it plausibly knows that " +
          "its record lacks (\"the way to the mill goes along the river\"), told as a fact and not as words to say. The " +
          "character says it in its own words and keeps it as a memory. It never states a secret that is not the " +
          "character's, and it reaches this character alone. Use it for a person or place YOU have made up or found: a " +
          "character never makes one up itself.",
      },
      player_said: {
        type: "string",
        maxLength: PLAYER_SAID_MAX,
        description:
          "What the player's character just said aloud, word for word, when they said something. Everyone in " +
          "the room hears it too, so leave it out when the words were not said in front of this character.",
      },
    },
    required: ["happening"],
  },
};

export const ACT_TOOL: AgentTool = {
  name: "act",
  description:
    "Records something visibly done by someone with NO record (a beast, a monster, a crowd, a sweeper), so the screen " +
    "can show it apart from narration. A character with a record decides its own deeds: call speak for it, never this. " +
    "Only for someone who acts: what a thing does (a lock holds, a door opens, a lamp goes out) is your narration. " +
    "Whoever is in the room will remember it.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      ...SPEAKER_PROPERTIES,
      what: {
        type: "string",
        maxLength: WHAT_MAX,
        description: "What someone with no record visibly does, third person without the name, e.g. \"Snaps at your heels.\"",
      },
    },
    required: ["what"],
  },
};

export const SPEECH_TOOL_NAMES: ReadonlySet<string> = new Set([SPEAK_TOOL.name, ACT_TOOL.name]);

// ── Input ─────────────────────────────────────────────────────────────────────


interface SpeakerRef {
  id: string | null;
  name: string | null;
}

export interface SpeakInput extends SpeakerRef {
  manner: string | null;
  happening: string;
  /** The player's own words, said to the speaker; who else heard them follows from `playerVolume`. */
  playerSaid: string | null;
  playerVolume: Volume;
  volume: Volume;
  whisperedTo: string[];
  alsoHeardBy: string[];
  via: string | null;
  /** What the narrator hands the speaker to know; the speaker alone has it (`speak.ts`). Only a recorded speaker may be taught. */
  teach: string | null;
}

export interface ActInput extends SpeakerRef {
  what: string;
}

function fail<T>(error: string): Parsed<T> {
  return { ok: false, error };
}

function text(input: Record<string, unknown>, key: string, max: number): Parsed<string | null> {
  const v = input[key];
  if (v === undefined) return { ok: true, value: null };
  if (typeof v !== "string") return fail(`${key} must be a string.`);
  const trimmed = v.trim();
  if (trimmed.length > max) return fail(`${key} is too long: at most ${max} characters.`);
  return { ok: true, value: trimmed };
}

function speakerOf(input: Record<string, unknown>): Parsed<SpeakerRef> {
  const id = text(input, "speaker_id", NAME_MAX);
  if (!id.ok) return id;
  const name = text(input, "speaker_name", NAME_MAX);
  if (!name.ok) return name;
  const hasId = id.value !== null && id.value !== "";
  const hasName = name.value !== null && name.value !== "";
  if (hasId && hasName) return fail("Give speaker_id or speaker_name, not both.");
  if (!hasId && !hasName) return fail("Say who: give speaker_id for a character with a record, or speaker_name.");
  if (hasId && !UUID_RE.test(id.value as string)) {
    return fail("speaker_id must be the uuid of a character record. For someone with no record use speaker_name.");
  }
  return { ok: true, value: { id: hasId ? (id.value as string) : null, name: hasName ? (name.value as string) : null } };
}

function volumeOf(input: Record<string, unknown>, key: string): Parsed<Volume> {
  const v = input[key];
  if (v === undefined) return { ok: true, value: "normal" };
  const found = VOLUMES.find((x) => x === v);
  return found ? { ok: true, value: found } : fail(`${key} must be whisper, normal or shout.`);
}

function listOf(input: Record<string, unknown>, key: string): Parsed<string[]> {
  const v = input[key];
  if (v === undefined) return { ok: true, value: [] };
  if (!Array.isArray(v)) return fail(`${key} must be a list of speaker_ids or names.`);
  if (v.length > LIST_MAX) return fail(`${key} lists too many characters: at most ${LIST_MAX}.`);
  const out: string[] = [];
  for (const entry of v) {
    if (typeof entry !== "string") return fail(`${key} must hold only strings.`);
    const t = entry.trim();
    if (t.length > NAME_MAX) return fail(`A ${key} entry is too long: at most ${NAME_MAX} characters.`);
    if (t) out.push(t);
  }
  return { ok: true, value: out };
}

function required(input: Record<string, unknown>, key: string, max: number): Parsed<string> {
  const t = text(input, key, max);
  if (!t.ok) return t;
  if (!t.value) return fail(`${key} is required and cannot be empty.`);
  return { ok: true, value: t.value };
}

export function parseSpeakInput(input: Record<string, unknown>): Parsed<SpeakInput> {
  const who = speakerOf(input);
  if (!who.ok) return who;
  const happening = required(input, "happening", HAPPENING_MAX);
  if (!happening.ok) return happening;
  const manner = text(input, "manner", MANNER_MAX);
  if (!manner.ok) return manner;
  if (who.value.id && manner.value) {
    return fail("manner is only for someone with no record: a recorded character's voice comes from its record.");
  }
  const playerSaid = text(input, "player_said", PLAYER_SAID_MAX);
  if (!playerSaid.ok) return playerSaid;
  const volume = volumeOf(input, "volume");
  if (!volume.ok) return volume;
  const playerVolume = volumeOf(input, "player_volume");
  if (!playerVolume.ok) return playerVolume;
  const whisperedTo = listOf(input, "whispered_to");
  if (!whisperedTo.ok) return whisperedTo;
  const alsoHeardBy = listOf(input, "also_heard_by");
  if (!alsoHeardBy.ok) return alsoHeardBy;
  const via = text(input, "via", VIA_MAX);
  if (!via.ok) return via;
  const teach = text(input, "teach", TEACH_MAX);
  if (!teach.ok) return teach;
  if (whisperedTo.value.length > 0 && volume.value !== "whisper") {
    return fail("whispered_to is only for volume whisper.");
  }
  // Words do not carry out of a room by themselves: it takes a raised voice or something that carries them.
  if (alsoHeardBy.value.length > 0 && volume.value !== "shout" && playerVolume.value !== "shout" && !via.value) {
    return fail("also_heard_by needs volume shout, or via naming the device that carries the words.");
  }
  return {
    ok: true,
    value: {
      ...who.value,
      manner: manner.value || null,
      happening: happening.value,
      playerSaid: playerSaid.value || null,
      playerVolume: playerVolume.value,
      volume: volume.value,
      whisperedTo: whisperedTo.value,
      alsoHeardBy: alsoHeardBy.value,
      via: via.value || null,
      teach: teach.value || null,
    },
  };
}

export function parseActInput(input: Record<string, unknown>): Parsed<ActInput> {
  const who = speakerOf(input);
  if (!who.ok) return who;
  const what = required(input, "what", WHAT_MAX);
  if (!what.ok) return what;
  return { ok: true, value: { ...who.value, what: what.value } };
}
