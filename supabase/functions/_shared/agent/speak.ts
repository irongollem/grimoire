// How a character takes its turn at the AI-run table (#1021). The narrator never writes a character's words or
// deeds: it calls `speak`, and the server makes a separate small model call that holds only that one character's own
// record, its own memories and what happened in its presence. What a character must not say or do is never in its
// call, so there is nothing for it to leak. This file is the tool: the exchange that follows one line (who answers
// whom, who is keen enough to interject, what was kept back). The answer format is in `characterTurn.ts`, the
// hearing rules in `hearing.ts`. Pure: every read and the model call are injected.

import { freshDeed } from "./deeds.ts";
import {
  characterTurn, heardLines, speakerSystem, type Remembered, type TurnAnswer,
} from "./characterTurn.ts";
import {
  answerEvent, hears, heardFrom, PLAYER_SPEAKER, recordlessSince, storedArrivals, storedEvents, trimHeard, unsaidBy, type HeardNames, type SpeechEvent, type Who,
} from "./hearing.ts";
import { candidateNames, withoutNames } from "./nameCheck.ts";
import { acquaintanceKey, appearanceOf, isAppearanceOf, maskNames, mentionsName, type Acquaintance, type PartyFace } from "./acquaintance.ts";
import { isPlayerName } from "./playerCharacter.ts";
import { ACT_TOOL, parseActInput, parseSpeakInput, SPEAK_TOOL } from "./speakInput.ts";
import type { StoredTurn } from "./transcript.ts";
import type { AgentLine, AgentUsage, AgentWithheld, CallModel } from "./types.ts";
import { UUID_RE } from "./parse.ts";

/** How many listeners are asked whether they react to one line. A crowd does not all answer at once. */
export const MAX_REACTIONS = 3;
/** Answers that may follow the first line of one call, whoever gives them: so a call yields four lines at most. */
export const MAX_CHAINED_ANSWERS = 3;
/** One character answers this often in one exchange, the first line included, so two people cannot argue for ever. */
export const MAX_ANSWERS_PER_CHARACTER = 2;
/** A listener speaks only when it wants this much (of 5), and only the keenest does. */
export const WANT_TO_SPEAK = 4;
/** A listener who wanted this much and did not get the floor keeps what it meant to say. */
export const WANT_TO_KEEP = 3;
/** What a listener who answered without saying how much it wants is taken to want. */
export const WANT_UNGIVEN = 3;


const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Which recorded character a bare name means, if any: the one whose shown name it is, or the only one whose shown
 * name holds every word of it ("Honeycomb" for "Apprentice Honeycomb"). Two candidates that both fit name nobody:
 * guessing between them would put words in the wrong mouth.
 */
export function pickRecorded(
  given: string,
  candidates: Array<{ id: string; shownName: string }>,
): { id: string; shownName: string } | null {
  const want = words(given);
  if (want.length === 0) return null;
  const exact = candidates.filter((c) => words(c.shownName).join(" ") === want.join(" "));
  // Two characters with the very same name fall through to the rule below, which names nobody.
  if (exact.length === 1) return exact[0];
  const holding = candidates.filter((c) => {
    const have = new Set(words(c.shownName));
    return want.every((w) => have.has(w));
  });
  return holding.length === 1 ? holding[0] : null;
}

/** `leads` is the work it can offer and the talk it has heard, already formatted (`leads.ts`); "" or absent for none. */
type Speaker = { id: string; shownName: string; profile: string; memories: string; leads?: string };

export interface SpeechToolsDeps {
  /** The stored conversation before this turn. */
  stored: StoredTurn[];
  /** A character with a record: null when there is none in this campaign. `shownName` is the disguise name while disguised. `memories` is already formatted ("" for none). */
  loadSpeaker(id: string): Promise<Speaker | null>;
  callModel: CallModel;
  signal?: AbortSignal;
  /** Characters of this campaign whose shown name might be this one. The match itself is `pickRecorded`. */
  findRecorded?(name: string): Promise<Array<{ id: string; shownName: string }>>;
  /**
   * Who is in the room with the party right now, read at the moment of each call so a `here` earlier in the same
   * turn counts (#1419): the recorded characters whose place is the party's place, by id, and the companions at the
   * table, by name. Null when the party has no place yet: nobody is refused then, and no recorded character hears.
   * Absent: the same as null.
   */
  inTheRoom?(): Promise<string[] | null>;
  /** A recorded character spoke or acted: for what is revealed to the played character once the turn is kept. */
  onSpoke?(characterId: string): void;
  /**
   * A character has just said or done something: its lines, the moment they exist. An exchange is several
   * characters answering each other, each by a call of its own that takes seconds, so the page can show each line
   * as it is said and the player can cut in between two of them. The same line objects come back in the call's
   * result, which is how a listener tells what it has already shown.
   */
  onSaid?(lines: AgentLine[]): void;
  /**
   * How an exchange left the floor: `cutShort` is true when the characters were still answering each other and
   * only the limits of one call stopped them, so the conversation has more in it (`floor.ts`).
   */
  onExchange?(ended: "to_player" | "open", cutShort: boolean): void;
  /**
   * Called with what a recorded character chose to remember (maintainer, 16 Nov 2026: a character writes its own
   * memories, so they grow in its own voice). The caller stores it once the turn itself is kept.
   */
  onRemember?(memory: { characterId: string } & Remembered): void;
  /**
   * Answers that may follow the first line. Production leaves it alone (`MAX_CHAINED_ANSWERS`); a test raises it to
   * show the per-character limit holds on its own, which the default total never lets anyone reach.
   */
  maxChainedAnswers?: number;
  /**
   * The party at the table, the played character and the companions (#1419 story 3). A character is told a party
   * member's name only once it knows it (`acquainted`, or heard said at this table); until then every call names them
   * by how they look. A line addressed TO the played character, by name or by how they look, is said to the player.
   */
  party?: readonly PartyFace[];
  /** The played character's id, among `party`; null or absent when the conversation has none. */
  playedId?: string | null;
  /** The pairs already known when the turn began: the DM's prep and every earlier turn. */
  acquainted?: readonly Acquaintance[];
  /**
   * Called when a recorded character hears a party member's name said for the first time this turn. The caller files
   * it once the turn itself is kept; a turn that is not kept teaches nobody.
   */
  onLearned?(pair: Acquaintance): void;
  /**
   * What of the narrator's `happening` the character is told (`happeningCheck.ts`): only what it perceives, and no
   * campaign secret. Never rejects; the caller fails open to the text whole. Absent: the text is told as written.
   */
  checkHappening?(happening: string): Promise<string>;
  /**
   * What of the narrator's `teach` the speaker is handed (`happeningCheck.ts` `teachKept`): minus anything that states a
   * campaign secret; null when nothing is left. Never rejects; the caller fails open to the text whole. Absent: as written.
   */
  checkTeach?(teach: string): Promise<string | null>;
  /**
   * Which of the proper names in a line a character said are ones the world does not have (#1419 story 4a): not known
   * to the campaign, not in `except`, and judged to be the name of a specific person, creature, group or place. Bounded
   * and failing open to none by its caller. Absent: nothing is held back.
   */
  checkNames?(said: string, except: readonly string[]): Promise<string[]>;
  /** The names of the world's peoples, told to every character as common knowledge. */
  peoples?: readonly string[];
  /**
   * The rest of the party who only act (`companionSpeaks` false). Their player has not let the AI speak for them, so
   * speaker_name naming one is refused: the call by id already is, and by name it was played as a stranger with no
   * record, a made-up voice cast from everyone (#1397: Chicory answered in a man's voice).
   */
  silentParty?: readonly string[];
}

export interface SpeechToolResult {
  content: string;
  isError: boolean;
  usage?: AgentUsage[];
  /** What the page shows, in order: a deed, then words, then the answers. */
  lines?: AgentLine[];
  /** What listeners kept back. Stored with the result for a later call; never shown. */
  withheld?: AgentWithheld[];
  /** Who was in earshot, as the server worked it out when the call ran (`hearing.ts`). Stored with the result. */
  heardBy?: string[];
}

const failure = (content: string, usage?: AgentUsage[]): SpeechToolResult =>
  usage ? { content, isError: true, usage } : { content, isError: true };

/** Who a line was said to, as far as the code can tell. */
type Target =
  | { kind: "player" }
  | { kind: "everyone" }
  | { kind: "character"; id: string; name: string }
  | { kind: "none" };

/** One character's go in the exchange. */
interface Said {
  speaker: { id: string | null; name: string };
  did: string | null;
  said: string | null;
  /** How `said` is delivered; null when plainly. */
  how: string | null;
  target: Target;
}

/** What the page and the narrator are told a line was said to; null when nobody in particular. */
function targetName(t: Target): string | null {
  if (t.kind === "character") return t.name;
  return t.kind === "everyone" ? "everyone" : null;
}

function linesOf(s: Said): AgentLine[] {
  const lines: AgentLine[] = [];
  if (s.did) lines.push({ kind: "acted", speaker: s.speaker, text: s.did });
  if (s.said) {
    const to = targetName(s.target);
    lines.push({ kind: "spoken", speaker: s.speaker, text: s.said, ...(to ? { to } : {}), ...(s.how ? { how: s.how } : {}) });
  }
  return lines;
}

export function makeSpeechTools(deps: SpeechToolsDeps) {
  const party = deps.party ?? [];
  const played = party.find((p) => p.id === deps.playedId) ?? null;
  const stored = storedEvents(deps.stored);
  // Who knows which party member's name, by `acquaintanceKey`; a character with no record is kept by its name for
  // this turn only (there is no row to file it in).
  const known = new Set((deps.acquainted ?? []).map((a) => acquaintanceKey(a.npcId, a.partyMemberId)));
  const norm = (s: string): string => s.trim().toLowerCase();
  const keyOf = (who: Who, p: PartyFace): string => acquaintanceKey(who.id ?? `name:${norm(who.name)}`, p.id);
  // A party member is never a stranger to the rest of the party.
  const isParty = (who: Who): boolean => party.some((p) => (who.id !== null ? p.id === who.id : norm(p.name) === norm(who.name)));
  const knows = (who: Who, p: PartyFace): boolean => isParty(who) || known.has(keyOf(who, p));
  /** How `who` is told who is who: the names of the party members it has not heard, put by how they look. */
  const namesFor = (who: Who): HeardNames => {
    const strangers = party.filter((p) => !knows(who, p));
    const wren = played !== null && strangers.includes(played) ? appearanceOf(played) : played !== null ? played.name : PLAYER_SPEAKER;
    return { player: wren, mask: (text) => (strangers.length === 0 ? text : maskNames(text, strangers)) };
  };
  const teach = (who: Who, text: string): void => {
    if (isParty(who) || (who.id === null && who.name.trim() === "")) return;
    for (const p of party) {
      if (!mentionsName(text, p.name) || known.has(keyOf(who, p))) continue;
      known.add(keyOf(who, p));
      if (who.id !== null) deps.onLearned?.({ npcId: who.id, partyMemberId: p.id });
    }
  };
  /**
   * Whoever heard a name said as words learns it: the player's words by their volume, each spoken line by its own, and
   * whoever said it. Read from the lines, with no model.
   */
  const learnFrom = (e: SpeechEvent): void => {
    const whoOf = (c: string): Who => (UUID_RE.test(c) ? { id: c, name: "" } : { id: null, name: c });
    const listeners = [...new Set([...e.inEarshot, ...e.alsoHeardBy, ...e.whisperedTo])].map(whoOf);
    const speaker: Who | null = e.speakerId !== null ? { id: e.speakerId, name: "" } : e.speakerName !== null ? { id: null, name: e.speakerName } : null;
    const isSpeaker = (who: Who, s: Who | null): boolean => s !== null && (who.id !== null ? who.id === s.id : s.id === null && norm(who.name) === norm(s.name));
    if (e.playerSaid !== null) {
      for (const who of [...(speaker ? [speaker] : []), ...listeners]) {
        if (isSpeaker(who, speaker) || hears(who, e, e.playerVolume) === "words") teach(who, e.playerSaid);
      }
    }
    for (const line of e.lines) {
      if (line.kind !== "spoken") continue;
      const sayer: Who = { id: line.speaker.id, name: line.speaker.name };
      for (const who of [sayer, ...listeners]) {
        if (isSpeaker(who, sayer) || hears(who, e, e.volume) === "words") teach(who, line.text);
      }
    }
  };
  // What this same turn produced so far: its rows are not stored yet, but a later call in the turn must hear them.
  const thisTurn: SpeechEvent[] = [];
  const allEvents = (): SpeechEvent[] => [...stored, ...thisTurn];
  // How many times the party has arrived somewhere: a person with no record is in earshot only since the last time.
  let visit = storedArrivals(deps.stored);

  /**
   * Who hears a call that runs now (#1419), as the server works it out and never as the narrator lists it: whoever
   * is in the room (recorded characters by id, companions by name), and the people with no record who have spoken
   * or acted since the party arrived here. The speaker is not among their own hearers.
   */
  function earshot(room: string[] | null, selfId: string | null, selfName: string): string[] {
    const heard: string[] = [];
    const seen = new Set<string>();
    const add = (who: string): void => {
      const key = who.trim().toLowerCase();
      if (key === "" || seen.has(key) || key === selfName.trim().toLowerCase() || who === selfId) return;
      seen.add(key);
      heard.push(who);
    };
    for (const who of room ?? []) add(who);
    for (const who of recordlessSince(allEvents(), visit)) add(who);
    return heard;
  }

  /** What this speaker has visibly done so far, oldest first: a posture they already hold is not told again (`deeds.ts`). */
  const deedsOf = (speaker: { id: string | null; name: string }): string[] =>
    allEvents().flatMap((e) => e.lines.filter((l) => l.kind === "acted" && (speaker.id !== null ? l.speaker.id === speaker.id : l.speaker.id === null && l.speaker.name === speaker.name)).map((l) => l.text));

  // A name that belongs to a character with a record must not be played as someone with none. Seen live
  // (16 Nov 2026): the narrator guessed an id, was refused, fell back to speaker_name "Honeycomb", and the player
  // met a stand-in who knew nothing of the promise made to her the sitting before. A lookup that fails is treated
  // as "no such record": it must not cost the turn.
  async function recordedBy(name: string): Promise<{ id: string; shownName: string } | null> {
    if (!deps.findRecorded) return null;
    try {
      return pickRecorded(name, await deps.findRecorded(name));
    } catch {
      return null;
    }
  }
  const useTheRecord = (r: { id: string; shownName: string }): string =>
    `${r.shownName} has a record in this campaign and decides their own deeds. Call speak with speaker_name "${r.shownName}", and describe what comes of what they try.`;

  // A character is read once a turn however many lines it takes part in; one that cannot be read is simply absent.
  const records = new Map<string, Promise<Speaker | null>>();
  function recordOf(id: string): Promise<Speaker | null> {
    let found = records.get(id);
    if (!found) {
      found = deps.loadSpeaker(id).catch(() => null);
      records.set(id, found);
    }
    return found;
  }

  // Everyone with a record who has had a say this turn, asked or not. Claimed before any model call, so two
  // characters asked in the same round do not each wake the other as a bystander.
  const voices = new Set<string>();
  // Characters the narrator itself is asking right now. Another line's answer never wakes one of them: the two
  // calls would speak for the same person at once.
  const inFlight = new Map<string, number>();

  /** Who a character named after TO, among the recorded characters that heard the line. */
  async function resolveTarget(raw: string | null, event: SpeechEvent, selfId: string | null): Promise<Target> {
    if (raw === null) return { kind: "none" };
    const n = raw.trim().toLowerCase();
    if (n === "player") return { kind: "player" };
    if (n === "everyone") return { kind: "everyone" };
    const ids = [...new Set([...event.inEarshot, ...event.alsoHeardBy])].filter(
      (id) => UUID_RE.test(id) && id !== selfId && hears({ id, name: "" }, event, event.volume) === "words",
    );
    const found = (await Promise.all(ids.map(recordOf))).filter((r): r is Speaker => r !== null);
    const picked = pickRecorded(raw, found);
    if (picked) return { kind: "character", id: picked.id, name: picked.shownName };
    // After the recorded people, so a character who shares the player's first name is still reachable by it.
    return played !== null && (isPlayerName(raw, played.name) || isAppearanceOf(raw, played)) ? { kind: "player" } : { kind: "none" };
  }

  type Held = TurnAnswer & { usages: AgentUsage[] };

  /**
   * A character's call, and the hold on what it names (#1419 story 4a): characters never invent places or people, only
   * the narrator creates content. Seen live, Floss sent the party to "the rim towns", which the campaign does not have.
   * The words are read for proper names the campaign does not know and the character was not told (not in its own call,
   * not the party's); if the judge says one is the name of a person or place, the character is asked once more with that
   * said, and a name that survives that costs its sentence. Fails open: anything that cannot be judged shows the line.
   */
  async function heldCall(system: string, happening: string): Promise<Held> {
    const call = (text: string) => characterTurn({ callModel: deps.callModel, system, happening: text, signal: deps.signal });
    const first = await call(happening);
    const plain = (t: TurnAnswer & { usage: AgentUsage }, usages: AgentUsage[]): Held => ({ ...t, usages });
    if (!deps.checkNames || first.said === null) return plain(first, [first.usage]);
    const named = await inventedIn(first.said, `${system}\n${happening}`);
    if (named.length === 0) return plain(first, [first.usage]);
    console.warn(`agent-turn: a character named ${named.length} place(s) or person(s) the world does not have; asked again.`);
    const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
    let second: (TurnAnswer & { usage: AgentUsage }) | null = null;
    try {
      second = await call(`${happening}\n\nYou named ${list}, which you do not know of. Say it again without naming people or places you do not know.`);
    } catch {
      // The second call failing costs the names, not the line: the first answer is cut below.
    }
    if (second === null) return cut(first, named, [first.usage]);
    const usages = [first.usage, second.usage];
    if (second.said === null) return plain(second, usages);
    const again = await inventedIn(second.said, `${system}\n${happening}`);
    if (again.length > 0) console.warn(`agent-turn: a character still named ${again.length} place(s) or person(s) the world does not have; the sentences were cut.`);
    return again.length === 0 ? plain(second, usages) : cut(second, again, usages);
  }

  /** The answer without the sentences that name `names`; a cue belongs to words, so it goes with them. */
  function cut(t: TurnAnswer, names: readonly string[], usages: AgentUsage[]): Held {
    const said = t.said === null ? null : withoutNames(t.said, names);
    return { ...t, said, how: said === null ? null : t.how, usages };
  }

  /** The names in `said` that are inventions. The party's own names and what the call told the character are never. */
  async function inventedIn(said: string, callText: string): Promise<string[]> {
    if (!deps.checkNames) return [];
    const told = callText.toLowerCase();
    const except = [
      ...party.flatMap((p) => [p.name, appearanceOf(p)]),
      // A verb that opens a sentence is read into the name ("Try Saltmarsh"), so the name without its first word counts too.
      ...candidateNames(said).filter((c) => told.includes(c.toLowerCase()) || (c.includes(" ") && told.includes(c.split(" ").slice(1).join(" ").toLowerCase()))),
    ];
    try {
      return await deps.checkNames(said, except);
    } catch {
      return [];
    }
  }

  /**
   * One character's answer to a line it heard: a call of its own, told what it heard through the hearing rules and
   * nothing of the narrator's. `nudge` says why it is being asked. A call that fails costs this voice only.
   */
  async function ask(record: Speaker, parent: SpeechEvent, nudge: string): Promise<{ record: Speaker; turn: Held } | null> {
    try {
      const who: Who = { id: record.id, name: record.shownName };
      const names = namesFor(who);
      const heardNow = heardFrom([parent], who, names);
      // Someone who only saw that a whisper passed has nothing to answer. The player's words are not what a listener answers here.
      if (!heardNow.some((h) => h.kind === "spoken" && h.fromPlayer !== true)) return null;
      const before = allEvents().filter((e) => e !== parent);
      const system = speakerSystem({
        name: record.shownName, profile: record.profile, manner: null, memories: record.memories,
        heard: trimHeard(heardFrom(before, who, names)), unsaid: unsaidBy(before, record.id),
        peoples: deps.peoples, leads: record.leads,
      });
      const answer = await heldCall(system, `${heardLines(heardNow)}\n\n${names.mask(nudge)}`);
      // A posture they already hold is not a deed: with nothing new done and nothing said, they have not answered.
      const turn = { ...answer, did: freshDeed(answer.did, deedsOf({ id: record.id, name: record.shownName })) };
      return { record, turn };
    } catch {
      return null;
    }
  }

  /** Puts an answer on the record of the turn: heard by the room, remembered, and the character is where the party is. */
  async function commit(record: Speaker, turn: TurnAnswer, parent: SpeechEvent): Promise<Said> {
    const speaker = { id: record.id, name: record.shownName };
    // Heard by the one they answered and by everyone else who was listening. A whisper stays between those it reached.
    const first = parent.speakerId ?? parent.speakerName;
    const others = [first, ...parent.inEarshot].filter((p): p is string => p !== null && p !== record.id);
    const quiet = parent.volume === "whisper";
    const event = answerEvent({
      speakerId: record.id, inEarshot: others, visit, lines: [],
      ...(quiet ? { volume: "whisper" as const, whisperedTo: [...parent.whisperedTo, ...(first ? [first] : [])].filter((p) => p !== record.id) } : {}),
    });
    const target = await resolveTarget(turn.to, event, record.id);
    const said: Said = { speaker, did: turn.did, said: turn.said, how: turn.how, target };
    event.lines = linesOf(said);
    thisTurn.push(event);
    learnFrom(event);
    voices.add(record.id);
    for (const memory of turn.remembered) deps.onRemember?.({ characterId: record.id, ...memory });
    deps.onSpoke?.(record.id);
    return said;
  }

  const answered = (a: { turn: TurnAnswer } | null): boolean => a !== null && (a.turn.said !== null || a.turn.did !== null);
  const wantOf = (turn: TurnAnswer): number => turn.want ?? WANT_UNGIVEN;

  /**
   * The people listening get a say of their own (maintainer, 17 Nov 2026: conversations should flow naturally,
   * characters "might seek each other even with the player there", and the player should "feel part of a group").
   * Until this, nobody spoke unless the narrator asked them, so a room of three was three interviews. Each
   * recorded character who heard the line is asked, in a call of their own, whether they say or do anything and how
   * much they want to. Only the keenest speaks (and only if they want it a lot); a listener who had something to say
   * and lost the floor keeps it for a later call. A listener is asked once a turn.
   */
  async function reactions(event: SpeechEvent): Promise<{ winner: { record: Speaker; turn: TurnAnswer } | null; withheld: AgentWithheld[]; usage: AgentUsage[] }> {
    const asked = event.inEarshot.filter((p) => UUID_RE.test(p) && !voices.has(p)).slice(0, MAX_REACTIONS);
    for (const id of asked) voices.add(id);
    const answers = await Promise.all(asked.map(async (id) => {
      const record = await recordOf(id);
      if (!record) return null;
      return ask(
        record, event,
        `Nobody spoke to you. People who are listening mostly say nothing: then answer DOES: - and SAYS: -. ` +
          `Speak or act only if you truly would: to object, to add what only you know, to tease, to back someone up, ` +
          `to ask the speaker something. Say it to them by name after TO. Also answer WANT: a number from 1 (it can ` +
          `wait) to 5 (you cannot let it pass) for how much you want to say it now.`,
      );
    }));
    const usage = answers.flatMap((a) => (a ? a.turn.usages : []));
    const speaking = answers.filter((a): a is NonNullable<typeof a> => answered(a));
    // Strictly greater, so a tie goes to whoever comes first in the room's list.
    let winner: (typeof speaking)[number] | null = null;
    for (const a of speaking) {
      if (wantOf(a.turn) >= WANT_TO_SPEAK && (winner === null || wantOf(a.turn) > wantOf(winner.turn))) winner = a;
    }
    const withheld: AgentWithheld[] = [];
    for (const a of speaking) {
      if (a === winner || a.turn.said === null || wantOf(a.turn) < WANT_TO_KEEP) continue;
      const to = targetName(await resolveTarget(a.turn.to, event, a.record.id));
      withheld.push({ speaker: { id: a.record.id, name: a.record.shownName }, text: a.turn.said, to });
    }
    return { winner, withheld, usage };
  }

  async function speak(raw: Record<string, unknown>): Promise<SpeechToolResult> {
    const parsed = parseSpeakInput(raw);
    if (!parsed.ok) return failure(parsed.error);
    const parsedInput = parsed.value;
    // Judged while the speaker is looked up: the character's call waits for it, nothing before it does.
    const perceived = deps.checkHappening === undefined ? Promise.resolve(parsedInput.happening) : deps.checkHappening(parsedInput.happening);
    // The same secret question as `happening`, asked beside it: only the speaker is told what it is taught.
    const handed: Promise<string | null> = parsedInput.teach === null || deps.checkTeach === undefined
      ? Promise.resolve(parsedInput.teach)
      : deps.checkTeach(parsedInput.teach).catch(() => parsedInput.teach);

    // A name is the way to say who speaks: a character with a record is found by it, and its record used. The model
    // does not copy a uuid reliably (it retypes it token by token), and once one slipped it copied its own slip:
    // Floss answered "no such character" six times in a row because her id was asked for and miscopied (2 Dec 2026).
    // An id is still taken, for two characters of the same name.
    let id = parsedInput.id;
    if (!id) {
      const named = (parsedInput.name as string).trim().toLowerCase();
      const silent = (deps.silentParty ?? []).find((n) => n.trim().toLowerCase() === named);
      if (silent !== undefined) return failure(`${silent} is one of the party and only acts: tell what ${silent} does in your own narration, with no words of theirs.`);
      const recorded = await recordedBy(parsedInput.name as string);
      if (recorded) id = recorded.id;
    }
    // A teach is handed to a character with a record, and a name that finds one is a record: refused before anything is claimed.
    if (!id && parsedInput.teach !== null) {
      return failure("teach is only for a character with a record: someone with no record knows nothing of its own, so put what they know into your narration.");
    }
    const input = { ...parsedInput, id, happening: await perceived };
    // Who is in the room is read now, not from the turn's start: a `here` earlier in this turn has already moved people.
    let room: string[] | null = null;
    try {
      room = deps.inTheRoom ? await deps.inTheRoom() : null;
    } catch {
      return failure("Who is in the room could not be read just now. Try the line again.");
    }

    let who: Who;
    let shownName: string;
    let profile: string | null = null;
    let memories = "";
    let leads = "";
    if (input.id) {
      // Read directly, not through the quiet lookup: a database that is down must fail the call, not read as "no such character".
      const record = await deps.loadSpeaker(input.id);
      if (record) records.set(input.id, Promise.resolve(record));
      if (!record) {
        return failure("No character with that speaker_id exists in this campaign. Say who speaks by speaker_name instead: a character with a record is found by their name.");
      }
      // Someone who is not in the room cannot speak in it, unless their words reach the party through something.
      // Refused before anything is claimed, so the refusal changes nothing and costs no once-only warning.
      if (room !== null && input.via === null && !room.includes(record.id)) {
        return failure(`${record.shownName} is not here. If they come in, call here with arrive first; if their words reach the party through something, name it in via.`);
      }
      voices.add(record.id);
      who = { id: record.id, name: record.shownName };
      shownName = record.shownName;
      profile = record.profile;
      memories = record.memories;
      leads = record.leads ?? "";
    } else {
      shownName = parsedInput.name as string;
      who = { id: null, name: shownName };
    }

    // Counted for as long as this call runs, so no other line's answer speaks for this character meanwhile.
    if (input.id) inFlight.set(input.id, (inFlight.get(input.id) ?? 0) + 1);
    try {
      // The player spoke to the speaker, so the speaker has heard the name before it answers (and the narrator's
      // happening, which quotes it, must not hide it from the one it was said to).
      if (input.playerSaid !== null) teach(who, input.playerSaid);
      const names = namesFor(who);
      const everything = allEvents();
      const taught = await handed;
      const system = speakerSystem({
        name: shownName, profile, manner: input.manner, memories, leads, taught,
        heard: trimHeard(heardFrom(everything, who, names)),
        unsaid: who.id ? unsaidBy(everything, who.id) : [],
        peoples: deps.peoples,
      });
      const answer = await heldCall(system, names.mask(input.happening));
      // A posture they already hold is not a deed (`deeds.ts`).
      const turn = { ...answer, did: freshDeed(answer.did, deedsOf({ id: who.id, name: shownName })) };
      if (!turn.said && !turn.did) return failure(`${shownName} neither says nor does anything new.`, turn.usages);

      // Only a character with a record has a ledger to keep it in, and only a turn in which it did or said
      // something is a moment that happened.
      if (who.id) {
        for (const memory of turn.remembered) deps.onRemember?.({ characterId: who.id, ...memory });
        // What it was handed is kept with the turn, like what it chose to remember, and only this character keeps it.
        if (taught !== null) deps.onRemember?.({ characterId: who.id, kind: "event", body: taught });
      }

      const speaker = { id: who.id, name: shownName };
      const event: SpeechEvent = {
        speakerId: input.id,
        speakerName: input.name ?? (input.id ? null : shownName),
        inEarshot: earshot(room, who.id, shownName),
        visit,
        happening: input.happening,
        playerSaid: input.playerSaid,
        playerVolume: input.playerVolume,
        volume: input.volume,
        whisperedTo: input.whisperedTo,
        alsoHeardBy: input.alsoHeardBy,
        carried: input.via !== null,
        lines: [],
        withheld: [],
      };
      const first: Said = { speaker, did: turn.did, said: turn.said, how: turn.how, target: await resolveTarget(turn.to, event, who.id) };
      event.lines = linesOf(first);
      thisTurn.push(event);
      learnFrom(event);
      if (who.id) deps.onSpoke?.(who.id);

      const exchange: Said[] = [first];
      // Every line of this call, in order, each told the moment it exists.
      const told: AgentLine[] = [];
      const tell = (said: Said): void => {
        const lines = linesOf(said);
        told.push(...lines);
        deps.onSaid?.(lines);
      };
      tell(first);
      const usage: AgentUsage[] = [...turn.usages];
      const counts = new Map<string, number>();
      if (who.id) counts.set(who.id, 1);
      let chained = 0;
      let cursor: { said: Said; event: SpeechEvent } = { said: first, event };

      // Said to nobody in particular, or to the player: whoever is keen enough may cut in, once.
      if (first.target.kind !== "character") {
        const r = await reactions(event);
        usage.push(...r.usage);
        event.withheld = r.withheld;
        if (r.winner) {
          const said = await commit(r.winner.record, r.winner.turn, event);
          exchange.push(said);
          tell(said);
          counts.set(r.winner.record.id, (counts.get(r.winner.record.id) ?? 0) + 1);
          chained++;
          cursor = { said, event: thisTurn[thisTurn.length - 1] };
        }
      }

      // Said to someone who heard it: they answer now, by code, with no round trip to the narrator. The chain ends
      // when a line is said to anyone else, at the limits, or when the one addressed would rather say nothing.
      // Whether the chain stopped only because of its limits, with someone still addressed and unanswered.
      let cutShort = false;
      while (cursor.said.target.kind === "character") {
        if (chained >= (deps.maxChainedAnswers ?? MAX_CHAINED_ANSWERS)) {
          cutShort = true;
          break;
        }
        const addressee = cursor.said.target;
        if ((counts.get(addressee.id) ?? 0) >= MAX_ANSWERS_PER_CHARACTER) {
          cutShort = true;
          break;
        }
        if ((inFlight.get(addressee.id) ?? 0) > (addressee.id === who.id ? 1 : 0)) break;
        const record = await recordOf(addressee.id);
        if (!record) break;
        chained++;
        counts.set(addressee.id, (counts.get(addressee.id) ?? 0) + 1);
        voices.add(addressee.id);
        const reply = await ask(
          record, cursor.event,
          // Seen live (17 Nov 2026): told simply to answer, characters thanked and agreed with each other in a
          // loop ("Thank you, Master Cantor. I will listen carefully."). Real people let agreement go unsaid.
          `${cursor.said.speaker.name} said this to you. Answer only if you have something to add: an objection, a ` +
            `fact, a question, a decision, a different view. If all you would do is agree, thank them or repeat what ` +
            `was said, say nothing: answer DOES: - and SAYS: -. A nod needs no words. If you answer, put after TO the ` +
            `name of the one you are answering.`,
        );
        if (!reply) break;
        usage.push(...reply.turn.usages);
        if (!answered(reply)) break;
        const said = await commit(record, reply.turn, cursor.event);
        exchange.push(said);
        tell(said);
        cursor = { said, event: thisTurn[thisTurn.length - 1] };
      }

      const withheld = event.withheld;
      // The narrator reads both parts to judge what comes of the deed. The note sits where the narrator is about to
      // write: told only in its standing rules, it twice repeated a character's line in its own words (live, 16 Nov 2026).
      const shown = "The player has already been shown all of this, word for word. Do not repeat, quote or paraphrase it.";
      const ended = cursor.said.target.kind === "player" ? "to_player" : "open";
      deps.onExchange?.(ended, cutShort);
      const content = JSON.stringify({
        ended,
        exchange: exchange.map((s) => ({ who: s.speaker.name, to: s.target.kind === "player" ? "player" : targetName(s.target), did: s.did, said: s.said })),
        shown,
      });
      return {
        content,
        isError: false,
        usage,
        lines: told,
        ...(withheld.length > 0 ? { withheld } : {}),
        ...(event.inEarshot.length > 0 ? { heardBy: event.inEarshot } : {}),
      };
    } finally {
      if (input.id) {
        const left = (inFlight.get(input.id) ?? 1) - 1;
        if (left > 0) inFlight.set(input.id, left);
        else inFlight.delete(input.id);
      }
    }
  }

  async function act(raw: Record<string, unknown>): Promise<SpeechToolResult> {
    const parsed = parseActInput(raw);
    if (!parsed.ok) return failure(parsed.error);
    const input = parsed.value;
    // A character with a record decides its own deeds, and the narrator knows secrets that character does not.
    if (input.id) {
      return failure("A character with a record decides its own deeds. Call speak for this character, and describe what comes of what they try. act is only for someone with no record.");
    }
    const recorded = await recordedBy(input.name as string);
    if (recorded) return failure(useTheRecord(recorded));
    const line: AgentLine = { kind: "acted", speaker: { id: null, name: input.name as string }, text: input.what };
    let room: string[] | null = null;
    try {
      room = deps.inTheRoom ? await deps.inTheRoom() : null;
    } catch {
      return failure("Who is in the room could not be read just now. Try again.");
    }
    const inEarshot = earshot(room, null, input.name as string);
    thisTurn.push(answerEvent({ speakerId: null, speakerName: input.name, inEarshot, visit, lines: [line] }));
    return { content: "Shown.", isError: false, lines: [line], ...(inEarshot.length > 0 ? { heardBy: inEarshot } : {}) };
  }

  return {
    tools: [SPEAK_TOOL, ACT_TOOL],
    /** The party arrived somewhere: the people with no record who were here are left behind. */
    arrived(): void {
      visit += 1;
    },
    async call(name: string, input: Record<string, unknown>): Promise<SpeechToolResult> {
      if (name === SPEAK_TOOL.name) return speak(input);
      if (name === ACT_TOOL.name) return act(input);
      return failure(`Unknown tool ${name}.`);
    },
  };
}
