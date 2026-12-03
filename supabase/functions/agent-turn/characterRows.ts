// Rules about the characters the table speaks for and makes up (NPCs and party members), apart from the queries.
import { aiMaySpeak, allowedPresence, defaultPresence, type Presence, type SpeechConsent } from "../../../src/aiTable/public/seats.ts";
import { COMPANIONS_MAX, type Companion } from "../_shared/agent/companions.ts";
import { audienceFromMembers } from "../_shared/audience.ts";
import { ledgerLines, summaryBlock, type Layers, type LedgerRow } from "../_shared/memoryLayers.ts";
import { shownNpcName } from "../_shared/npcProfile.ts";
import type { AiProvenance } from "../_shared/provenance/types.ts";

type Row = Record<string, unknown>;

/** Characters found by name and by disguise, each once, shown under the name the party knows them by. */
export function foundCharacters(byName: readonly Row[], byDisguise: readonly Row[]): Array<{ id: string; shownName: string }> {
  const seen = new Map<string, { id: string; shownName: string }>();
  for (const n of [...byName, ...byDisguise]) {
    seen.set(n.id as string, {
      id: n.id as string,
      shownName: shownNpcName({
        name: n.name as string,
        disguise_name: n.disguise_name as string | null,
        is_revealed: n.is_revealed === true,
      }),
    });
  }
  return [...seen.values()];
}

/** Whether a record is one the table made and nobody has edited since: the only kind the table may rewrite. */
export function isUntouchedTableCharacter(provenance: unknown): boolean {
  const p = provenance as { generatorType?: unknown; edited?: unknown } | null | undefined;
  return p?.generatorType === "agent_turn_character" && p.edited === false;
}

/** The columns of a rewrite of a character the table made: the backstory always, the occupation only when one was given. */
export function characterRewrite(intro: { about: string; occupation: string | null }, provenance: AiProvenance): Row {
  return { backstory: intro.about, ...(intro.occupation === null ? {} : { occupation: intro.occupation }), ai_provenance: provenance };
}

/** A new character the narrator made up: placed here when it is here, shown to the player's character only when it knows of them. */
export function characterInsert(
  ctx: { userId: string; campaignId: string; locationId: string | null; memberId: string | null },
  intro: { name: string; occupation: string | null; about: string; here: boolean; known: boolean },
  provenance: AiProvenance,
): Row {
  return {
    user_id: ctx.userId,
    campaign_id: ctx.campaignId,
    name: intro.name,
    occupation: intro.occupation,
    backstory: intro.about,
    location_id: intro.here ? ctx.locationId : null,
    ...audienceFromMembers(intro.known && ctx.memberId !== null ? [ctx.memberId] : []),
    ai_provenance: provenance,
  };
}

/** One of a thing leaves the belongings: the row goes when it was the last. */
export function afterUse(quantity: number): { kind: "update"; quantity: number } | { kind: "delete" } {
  const left = quantity - 1;
  return left > 0 ? { kind: "update", quantity: left } : { kind: "delete" };
}

/** A party member's own memory layers as their call reads them: the summary, then the keystones and the recent memories oldest first; "" when there are none. */
export function companionMemoriesText<R extends LedgerRow>(layers: Layers<R>): string {
  const lines = ledgerLines(layers).map((m) => `- ${m.body}`);
  const memories = lines.length === 0 ? "" : `What you remember of this story so far:\n${lines.join("\n")}`;
  return [summaryBlock(layers.summary), memories].filter((part) => part !== "").join("\n\n");
}

/** The columns `aiMaySpeak` reads, for every query that decides whether a party member speaks. */
export const AI_SPEAKS_COLUMNS = "ai_speaks, is_dm_managed, owner_user_id";

/** A party member's row as the consent rule reads it (`src/aiTable/public/seats.ts`). */
export function consentOf(row: Row, claimed: boolean): SpeechConsent {
  return { aiSpeaks: row.ai_speaks === true, dmManaged: row.is_dm_managed === true, owned: typeof row.owner_user_id === "string", claimed };
}

/** `claimed`: a member of the campaign holds this character (`campaign_members.party_member_id`). */
export function asCompanion<T extends object>(member: T, row: Row, claimed: boolean): T & Pick<Companion, "aiSpeaks"> {
  return { ...member, aiSpeaks: aiMaySpeak(consentOf(row, claimed)) };
}

/** The kinds the table pins when it writes them. */
const KEYSTONE_KINDS: ReadonlySet<string> = new Set(["promise", "deceived"]);

/** Whether a character's id is a character, or a party member, of this campaign decides where its memory is filed. */
export function memoryRowsFor(input: {
  memories: ReadonlyArray<{ characterId: string; kind: string; body: string }>;
  npcIds: ReadonlySet<string>;
  memberIds: ReadonlySet<string>;
  campaignId: string;
  userId: string;
  campaignSessionId: string | null;
  provenance: AiProvenance;
}): { npcRows: Row[]; memberRows: Row[] } {
  const common = (m: { kind: string; body: string }) => ({
    campaign_id: input.campaignId,
    user_id: input.userId,
    kind: m.kind,
    body: m.body,
    session_id: input.campaignSessionId,
    ai_provenance: input.provenance,
    // A promise and a believed lie are the writers' default keystones: they must not age out of the call (the DM may unpin).
    keystone: KEYSTONE_KINDS.has(m.kind),
  });
  return {
    npcRows: input.memories.filter((m) => input.npcIds.has(m.characterId)).map((m) => ({ npc_id: m.characterId, ...common(m) })),
    // What one of the party lived through while their player was away: theirs to read when they are back.
    memberRows: input.memories.filter((m) => input.memberIds.has(m.characterId)).map((m) => ({ party_member_id: m.characterId, ...common(m) })),
  };
}

/**
 * The party members who join the played one's table at this sitting, and whether each speaks for themselves: everyone
 * but the played one and those whose seat says away, in order, no more than `COMPANIONS_MAX`. The cap counts only
 * who is there, so an away member does not take a place from someone present. A member with no seat (a sitting from
 * before seats) takes the default one, so an old conversation reads as it did.
 */
export function seatedCompanionRows(
  rows: readonly Row[],
  playedId: string | null,
  claimedIds: ReadonlySet<string>,
  seats: ReadonlyMap<string, Presence>,
): Array<{ row: Row; aiSpeaks: boolean }> {
  return rows
    .filter((row) => row.id !== playedId)
    .flatMap((row) => {
      const consent = consentOf(row, claimedIds.has(row.id as string));
      const presence = allowedPresence(seats.get(row.id as string) ?? defaultPresence(consent), consent);
      return presence === "absent" ? [] : [{ row, aiSpeaks: presence === "speaking" }];
    })
    .slice(0, COMPANIONS_MAX);
}

/**
 * The seat rows of a new sitting: one per party member of the campaign but the played one, each the player's choice
 * kept within what the member's player allows (speaking for someone who has not consented is there, not speaking).
 */
export function seatRows(input: {
  sessionId: string;
  userId: string;
  members: readonly Row[];
  claimedIds: ReadonlySet<string>;
  playedId: string | null;
  chosen: Readonly<Record<string, Presence>> | undefined;
}): Row[] {
  return input.members
    .filter((m) => m.id !== input.playedId)
    .map((m) => {
      const consent = consentOf(m, input.claimedIds.has(m.id as string));
      const presence = allowedPresence(input.chosen?.[m.id as string] ?? defaultPresence(consent), consent);
      return { session_id: input.sessionId, party_member_id: m.id, user_id: input.userId, presence };
    });
}
