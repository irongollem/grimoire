// What a turn request says and how the player's message reaches the narrator (#1205, #1021). Split from `handler.ts`
// so the handler holds the turn's rules. Pure.

import { parseSky, type Sky } from "../_shared/agent/sky.ts";
import type { TurnBudget } from "../_shared/agent/fightChange.ts";
import { parseRollAnswer, type RollAnswer } from "../_shared/agent/playerRoll.ts";
import { UUID_RE } from "../_shared/agent/parse.ts";
import { isPresence, type Presence } from "../../../src/aiTable/public/seats.ts";

/** The most seats one request names: a party is a handful, and this only stops an unbounded map becoming rows. */
export const SEATS_MAX = 50;

/** The longest message a player may send. */
export const MAX_MESSAGE_CHARS = 4000;

export interface AgentTurnBody {
  campaignId: string;
  sessionId?: string;
  /**
   * Where a NEW conversation begins. The page knows where the player sat down (the place they opened the table
   * from), and a narrator left to find it spends a turn searching: 21 s live, against 4 s with the place known.
   * Refused together with `sessionId`: a conversation already under way is moved by the narrator, never by a request.
   */
  startLocationId?: string;
  /**
   * The campaign character the player plays, for a NEW conversation only: the conversation keeps it. Refused together
   * with `sessionId`, like `startLocationId`: who is played is chosen once, when the table is sat down at.
   */
  characterId?: string;
  /**
   * The voice the host gives the Narrator, for a NEW conversation only (the table keeps it; the host changes it on
   * the table's own row afterwards). Refused together with `sessionId`, like the two above.
   */
  narratorVoice?: "male" | "female";
  /**
   * Who sits at a NEW conversation besides the played character: away, there, or speaking, by party member id
   * (`src/aiTable/public/seats.ts`). Refused together with `sessionId`, like the choices above. A member the request
   * leaves out takes the default seat.
   */
  seats?: Record<string, Presence>;
  message: string;
  /** Enter says it aloud, Alt+Enter does it: the player chooses, nothing guesses from the wording. */
  /** `correct`: the player overrules what was told ("That's not what happened"); what they write is true from now on. */
  mode: "say" | "do" | "ask" | "correct";
  /**
   * The player's answer to a roll the narrator asked for. With it the message may be empty: a roll alone is a turn.
   * Refused by the handler when nothing was asked.
   */
  roll?: RollAnswer;
  /**
   * The player has just sat down and has said nothing yet: the Dungeon Master opens the scene. Only for a NEW
   * conversation, with an empty message and no roll. A table that waits for the player to speak first into an
   * empty page is not how a session begins.
   */
  opening?: true;
  /** A fight at the table has ended and the page asks the narrator to tell what comes of it. */
  aftermath?: true;
  /**
   * In a fight on the board it is the turn of someone who is there with the party and has no stat block the rules
   * could play: the page asks what they do with their six seconds. The name is theirs as the fight lists them.
   */
  helperTurn?: { name: string };
  /**
   * In a fight on the board a foe with a mind and a tongue has just had a turn that earns a line (`foeLine.ts` on
   * the page decides when): the page asks what it says. The name is the foe's as the fight lists it, and the moment
   * is one of a fixed few; the words of the instruction are this function's, never the page's.
   */
  foeLine?: { name: string; moment: FoeMoment };
  /** The weather where the party stands, as the page worked it out from the campaign's calendar (`sky.ts`). */
  sky?: Sky;
  /**
   * The characters still had the floor when the last turn ended, and the player says nothing: they go on
   * (`floor.ts`). No words of the player's, in a conversation that exists.
   */
  listening?: true;
  /** In a fight on the board: whose turn it is and what the player's turn still holds, as the page has it. */
  fightTurn?: TurnBudget;
}


export function parseBody(raw: unknown): { ok: true; body: AgentTurnBody } | { ok: false } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false };
  const r = raw as Record<string, unknown>;
  if (typeof r.campaignId !== "string" || !UUID_RE.test(r.campaignId)) return { ok: false };
  if (r.sessionId !== undefined && (typeof r.sessionId !== "string" || !UUID_RE.test(r.sessionId))) return { ok: false };
  if (typeof r.message !== "string") return { ok: false };
  const message = r.message.trim();
  let roll: RollAnswer | undefined;
  if (r.roll !== undefined) {
    const parsed = parseRollAnswer(r.roll);
    if (parsed === null) return { ok: false };
    roll = parsed;
  }
  // Only a literal true opens a scene; anything else is an ordinary request, and an empty one is refused below.
  const opening = r.opening === true;
  // An opening belongs to a conversation that does not exist yet and carries nothing of the player's.
  if (opening && (r.sessionId !== undefined || message.length > 0 || roll !== undefined)) return { ok: false };
  // The fight has ended and the page asks for what comes of it: no words of the player's, in a conversation that exists.
  const aftermath = r.aftermath === true;
  if (aftermath && (opening || r.sessionId === undefined || message.length > 0 || roll !== undefined)) return { ok: false };
  // Someone else's turn in the fight: no words of the player's, in a conversation that exists.
  let helperTurn: { name: string } | undefined;
  if (r.helperTurn !== undefined) {
    const h = r.helperTurn;
    if (typeof h !== "object" || h === null || Array.isArray(h)) return { ok: false };
    const { name } = h as Record<string, unknown>;
    if (typeof name !== "string" || name.trim() === "" || name.length > HELPER_NAME_MAX) return { ok: false };
    if (opening || aftermath || r.sessionId === undefined || message.length > 0 || roll !== undefined) return { ok: false };
    helperTurn = { name: name.trim() };
  }
  // A foe's line in the fight: no words of the player's, in a conversation that exists, and nothing else at once.
  let foeLine: { name: string; moment: FoeMoment } | undefined;
  if (r.foeLine !== undefined) {
    const f = r.foeLine;
    if (typeof f !== "object" || f === null || Array.isArray(f)) return { ok: false };
    const { name, moment } = f as Record<string, unknown>;
    if (typeof name !== "string" || name.trim() === "" || name.length > HELPER_NAME_MAX) return { ok: false };
    if (typeof moment !== "string" || !(FOE_MOMENTS as readonly string[]).includes(moment)) return { ok: false };
    if (opening || aftermath || helperTurn !== undefined || r.sessionId === undefined || message.length > 0 || roll !== undefined) return { ok: false };
    foeLine = { name: name.trim(), moment: moment as FoeMoment };
  }
  // The player listens while the characters go on: no words of the player's, in a conversation that exists.
  const listening = r.listening === true;
  if (listening && (opening || aftermath || helperTurn !== undefined || foeLine !== undefined || r.sessionId === undefined || message.length > 0 || roll !== undefined)) return { ok: false };
  // Only a roll, an opening, a fight's aftermath, someone else's turn or listening makes a turn without words.
  if ((message.length < 1 && roll === undefined && !opening && !aftermath && helperTurn === undefined && foeLine === undefined && !listening) || message.length > MAX_MESSAGE_CHARS) return { ok: false };
  if (r.mode !== "say" && r.mode !== "do" && r.mode !== "ask" && r.mode !== "correct") return { ok: false };
  // A correction is the player's own sentence about the story: never a roll's answer, an opening or anyone else's turn.
  if (r.mode === "correct" && (message.length < 1 || roll !== undefined || opening || aftermath || helperTurn !== undefined || foeLine !== undefined || listening || r.sessionId === undefined)) return { ok: false };
  // Refused when it is not a sky the weather system could give: nothing of the page's own wording goes on.
  let sky: Sky | undefined;
  if (r.sky !== undefined) {
    const parsed = parseSky(r.sky);
    if (parsed === null) return { ok: false };
    sky = parsed;
  }
  let fightTurn: TurnBudget | undefined;
  if (r.fightTurn !== undefined) {
    const t = r.fightTurn;
    if (typeof t !== "object" || t === null || Array.isArray(t)) return { ok: false };
    const { yours, action, bonus, reaction, words } = t as Record<string, unknown>;
    if (![yours, action, bonus, reaction, words].every((v) => typeof v === "boolean")) return { ok: false };
    fightTurn = { yours: yours as boolean, action: action as boolean, bonus: bonus as boolean, reaction: reaction as boolean, words: words as boolean };
  }
  if (r.startLocationId !== undefined) {
    if (typeof r.startLocationId !== "string" || !UUID_RE.test(r.startLocationId)) return { ok: false };
    if (r.sessionId !== undefined) return { ok: false };
  }
  if (r.characterId !== undefined) {
    if (typeof r.characterId !== "string" || !UUID_RE.test(r.characterId) || r.sessionId !== undefined) return { ok: false };
  }
  if (r.narratorVoice !== undefined && ((r.narratorVoice !== "male" && r.narratorVoice !== "female") || r.sessionId !== undefined)) return { ok: false };
  let seats: Record<string, Presence> | undefined;
  if (r.seats !== undefined) {
    const raw = r.seats;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw) || r.sessionId !== undefined) return { ok: false };
    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.length > SEATS_MAX) return { ok: false };
    seats = {};
    for (const [id, presence] of entries) {
      if (!UUID_RE.test(id) || !isPresence(presence)) return { ok: false };
      seats[id] = presence;
    }
  }
  return {
    ok: true,
    body: {
      campaignId: r.campaignId, sessionId: r.sessionId, startLocationId: r.startLocationId, characterId: r.characterId,
      ...(r.narratorVoice === undefined ? {} : { narratorVoice: r.narratorVoice }),
      ...(seats === undefined ? {} : { seats }),
      message, mode: r.mode, ...(roll === undefined ? {} : { roll }), ...(opening ? { opening: true as const } : {}),
      ...(aftermath ? { aftermath: true as const } : {}),
      ...(helperTurn === undefined ? {} : { helperTurn }),
      ...(foeLine === undefined ? {} : { foeLine }),
      ...(sky === undefined ? {} : { sky }),
      ...(listening ? { listening: true as const } : {}),
      ...(fightTurn === undefined ? {} : { fightTurn }),
    },
  };
}

/**
 * The player's message as the narrator reads it. The words themselves are never changed. The button is a hint, not
 * a ruling (maintainer, 16 Nov 2026): it styles the box and settles wording that could be either, but "I crawl
 * towards the tree" sent as said is still a deed, and "nice weather, ain't it!" sent as done is still speech.
 */
export function playerText(mode: "say" | "do" | "ask" | "correct", message: string): string {
  // "That's not what happened" (the maintainer, 18 Nov 2026): the player overrules the story, a death most of all,
  // and "not every player especially kids, like to accept that". A correction forward, not a rewind: nothing is
  // replayed, the sentence becomes true and the game is repaired to fit it. Nothing is out of its reach ("we're
  // not gatekeeping").
  if (mode === "correct") {
    return (
      "The player overrules what was told. This is what happened instead, and it is true from now on:\n" +
      `${message}\n` +
      "Do not argue, bargain, ask whether they are sure or make it cost them something: the table is theirs. Nobody " +
      "in the story notices that anything was changed; for them it always went this way. First repair the game so " +
      "it fits, with the tools you have: put a fact on record with what is true now, passing as closes the id of " +
      "the fact it overtakes when one is listed under \"On record\"; set the character's hit points right with " +
      "set_right when the correction changes how hurt they are; give back or take away what changed hands; put a " +
      "quest, an objective or a clock back where the corrected story has it; take_days_back when days the story told " +
      "did not pass; call_off_fight when the corrected story has the fight on the table end otherwise or never " +
      "happen (no roll, no cost). Change only what the correction touches. Then tell on from the " +
      "corrected moment in two to four sentences, as if it had always gone so, and decide nothing more for the " +
      "player's character than their sentence says."
    );
  }
  // A question to the Dungeon Master is the player speaking, not the character (maintainer, 17 Nov 2026: "ben ik nu
  // alleen hier?" was answered as words spoken into an empty room). Nothing in the story happens because of it.
  if (mode === "ask") {
    return (
      "The player asks you, the Dungeon Master, this out of character. Their character does not say or do it, nobody " +
      "in the story hears it, and no time passes:\n" +
      `${message}\n` +
      "A question is always answered in words, even after looking things up: never end this reply with no text. " +
      "Answer the player plainly and briefly in your own text: what their character can see, hear or would know " +
      "here, what they could do, or how a rule works. Give no character a line for it, move nothing, start nothing, " +
      "and tell nothing their character could not perceive or know. When the answer is something you make up (a memory, " +
      "a detail the campaign never wrote), it is as true as anything else you invent: put it on record in this reply, " +
      "and give a named person who has no record yet their own with introduce."
    );
  }
  return mode === "say"
    ? `The player sent this as something their character says aloud:\n${message}`
    : `The player sent this as something their character does:\n${message}`;
}

/**
 * What the narrator reads in place of a player's message when a sitting opens. It asks for the scene and nothing
 * more: the player has not acted, so nothing may be decided for them, and no roll or mark belongs to an opening.
 */
/**
 * What the narrator reads in place of a player's message when a fight at the table has just ended. The state at
 * the head of the turn says how it stands; this only asks for the telling.
 */
export const HELPER_NAME_MAX = 120;

/**
 * What the narrator is asked when the turn in a fight is a helper's: someone with the party who is no fighter by
 * the rules (no stat block), so their turn is their own choice, made by their own call like anything they say or do
 * (the maintainer, 17 Nov 2026: "if they are commoners they can still help erect barricades, or extinguish fires").
 */
export function helperTurnText(name: string): string {
  return (
    `In the fight on the board it is now ${name}'s turn. ${name} is with the party and is no fighter: they have about ` +
    "six seconds. Call speak for them once, with what they can see of the fight right now (who is down, who is near " +
    "them, what is burning, blocked or within reach), and let them decide the one thing they do: drag something into " +
    "a doorway, pull someone clear, put out a flame, throw something, call a warning, hide. Then say in one sentence " +
    "what comes of it. When it changes the fight (a foe hindered, a way blocked), roll for it yourself with the roll " +
    "tool and rule it with fight_change, costing nothing: it is their turn, not the player's. They do not attack as " +
    "a trained fighter would and deal no damage worth a roll unless what they use would. Keep it short: the fight " +
    "is waiting. Decide nothing for the player's character."
  );
}

/** The moments a foe speaks at, as the page names them (`src/aiTable/public/foeLine.ts`, held equal by a test). */
export const FOE_MOMENTS = ["dropped_you", "hit_hard", "ally_fell", "badly_hurt", "learned"] as const;
export type FoeMoment = (typeof FOE_MOMENTS)[number];

const FOE_MOMENT_TEXT: Record<FoeMoment, string> = {
  dropped_you: "has just put the player's character down",
  hit_hard: "has just hit the player's character hard",
  ally_fell: "has just seen one of its own side fall",
  badly_hurt: "is badly hurt now, more than half its strength gone",
  learned: "has just found out that what it did barely hurts its target; it may call that out to its own side, in its own words, without naming a game term",
};

/**
 * What the narrator is asked when a foe's turn has earned a line (the maintainer, 18 Nov 2026: "smart enemies may
 * speak and or mock players during a fight"). One line, in character, and nothing on the board changes: the rules
 * have already played the turn.
 */
export function foeLineText(name: string, moment: FoeMoment): string {
  return (
    `In the fight on the board, ${name} ${FOE_MOMENT_TEXT[moment]}. ${name} has a mind and a tongue and says one ` +
    "short line now, as that creature would: a taunt, a threat, a curse, a shout to its own side. If it has a record " +
    "in the campaign, call speak for it once, telling it only what it can see of the fight; if it has none, write " +
    "its line yourself, with a few words of how it says it. One line, at most two sentences, and nothing else: its " +
    "turn is already played, so it does nothing more, nothing on the board changes, no roll and no fight_change. " +
    "Cruel is fine where the creature is cruel; it stays a villain of a story told at a table. Decide nothing for " +
    "the player's character."
  );
}

export const AFTERMATH_TEXT =
  "The fight has just ended on the board; the section \"Fights\" says how it stands. Tell what comes of it now, in a " +
  "few sentences, from that and nothing else: who is down stays down. Decide nothing for the player's character.";

export const OPENING_TEXT =
  "The player has just sat down at the table and has not said or done anything yet. Open the scene, speaking to them " +
  "as \"you\": two to four sentences that begin with what the senses take in (a smell, a sound, the light, the cold), " +
  "drawn from the place as it is described, then who is here and what they are doing. Show the place; do not sum " +
  "up the adventure or list what remains to be done. If the record shows the story is already under way, one " +
  "sentence may recall the last thing that happened. Someone present may greet them or carry on with what they " +
  "were doing (call speak for that). Decide nothing for the player's character, ask for no roll, and mark no quest move.";
