import { describe, expect, it } from "vitest";
import type { Acquaintance } from "./acquaintance";
import { makeSpeechTools } from "./speak";
import { A, B, byCharacter, C, cast, room as inRoom } from "./speechTestKit";

const WREN = { id: "99999999-9999-4999-8999-999999999999", name: "Wren Ashfield", pronouns: "she/her", species: "Halfling" };
const FOLIO = { id: "88888888-8888-4888-8888-888888888888", name: "Folio Gray", pronouns: "he/him", species: "Elf" };

function table(model: ReturnType<typeof byCharacter>, who: string[], extra: Partial<Parameters<typeof makeSpeechTools>[0]> = {}) {
  const learned: Acquaintance[] = [];
  const speech = makeSpeechTools({
    stored: [], loadSpeaker: cast, callModel: model.callModel, party: [WREN, FOLIO], playedId: WREN.id,
    onLearned: (pair) => learned.push(pair), ...inRoom(...who), ...extra,
  });
  return { speech, learned };
}
const pair = (npcId: string, member = WREN): Acquaintance => ({ npcId, partyMemberId: member.id });
const sent = (m: ReturnType<typeof byCharacter>, i: number): string => JSON.stringify(m.requests[i]);

describe("a character that has not heard the player's character's name", () => {
  // Bug caught (seen live, 5 Dec 2026): every call was handed the player character's real name.
  it("hears the player's words labelled by how they look, never by name", async () => {
    const m = byCharacter({ Alda: ["SAYS: Ask Bren.\nTO: Bren"] });
    await table(m, [A, B]).speech.call("speak", { speaker_id: A, happening: "h", player_said: "Who has the keys?" });
    expect(m.asked).toEqual(["Alda", "Bren"]);
    expect(sent(m, 1)).toContain("a halfling woman said: Who has the keys?");
    expect(sent(m, 1)).not.toContain("Wren");
  });

  // Bug caught: the narrator's happening carries the name, and the character reads it as written.
  it("is told the happening with the name replaced, and a character who knows it with the name kept", async () => {
    const strange = byCharacter({ Alda: ["SAYS: Hm."] });
    await table(strange, [A]).speech.call("speak", { speaker_id: A, happening: "Wren Ashfield walks in and Wren smiles." });
    expect(sent(strange, 0)).toContain("a halfling woman walks in and a halfling woman smiles.");
    expect(sent(strange, 0)).not.toContain("Wren");

    const friend = byCharacter({ Alda: ["SAYS: Hm."] });
    await table(friend, [A], { acquainted: [pair(A)] }).speech.call("speak", { speaker_id: A, happening: "Wren Ashfield walks in." });
    expect(sent(friend, 0)).toContain("Wren Ashfield walks in.");
  });

  // Bug caught: the narrator's happening quotes the introduction, and masking it hid the name from the one it was said to.
  it("is not kept from a name the player just said to it, even when the narrator's happening repeats it", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm."] });
    await table(m, [A]).speech.call("speak", { speaker_id: A, happening: "Wren Ashfield offers a hand.", player_said: "I'm Wren." });
    expect(sent(m, 0)).toContain("Wren Ashfield offers a hand.");
  });

  it("is told a companion's name by how they look too, until it has heard it", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm."] });
    await table(m, [A]).speech.call("speak", { speaker_id: A, happening: "Folio Gray nods." });
    expect(sent(m, 0)).toContain("an elf man nods.");
    expect(sent(m, 0)).not.toContain("Folio");
  });

  // Bug caught: the instruction that says who spoke to the answerer named a party member the answerer has not heard of.
  it("is not told a party member's name by the line that asks it to answer", async () => {
    const m = byCharacter({ Alda: ["SAYS: Well?\nTO: Bren"] });
    const alda = { id: A, name: "Alda", pronouns: "he/him", species: "Elf" };
    await table(m, [A, B], { party: [alda] }).speech.call("speak", { speaker_id: A, happening: "h" });
    expect(sent(m, 1)).toContain("an elf man said this to you.");
    expect(sent(m, 1)).not.toContain("Alda said this to you");
  });

  it("is never kept from a party member's name by a party member's own call", async () => {
    const m = byCharacter({});
    await table(m, [], { loadSpeaker: async () => null }).speech.call("speak", { speaker_name: "Folio Gray", happening: "Wren Ashfield asks you." });
    expect(sent(m, 0)).toContain("Wren Ashfield asks you.");
  });
});

describe("who learns a name", () => {
  // Bug caught: nobody ever filed an introduction, so every character stayed a stranger for good.
  it("is everyone who heard it said as words: the speaker and the room", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm."] });
    const t = table(m, [A, B, C]);
    await t.speech.call("speak", { speaker_id: A, happening: "h", player_said: "I'm Wren." });
    expect(t.learned).toEqual(expect.arrayContaining([pair(A), pair(B), pair(C)]));
    expect(t.learned).toHaveLength(3);
  });

  // Bug caught: a whisper's words filed for the whole room.
  it("is only the one it was whispered to, when the player whispers it", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm."] });
    const t = table(m, [A, B, C]);
    await t.speech.call("speak", { speaker_id: A, happening: "h", player_said: "I'm Wren.", volume: "whisper", player_volume: "whisper", whispered_to: [B] });
    expect(t.learned).toEqual(expect.arrayContaining([pair(A), pair(B)]));
    expect(t.learned).not.toContainEqual(pair(C));
  });

  it("is also learned from a line a character says, by those who heard it", async () => {
    const m = byCharacter({ Alda: ["SAYS: Folio Gray, this is Wren."] });
    const t = table(m, [A, B]);
    await t.speech.call("speak", { speaker_id: A, happening: "h" });
    expect(t.learned).toEqual(expect.arrayContaining([pair(A), pair(B), pair(A, FOLIO), pair(B, FOLIO)]));
  });

  it("learns a companion's name the same way, and not the played character's when it was not said", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm."] });
    const t = table(m, [A, B]);
    await t.speech.call("speak", { speaker_id: A, happening: "h", player_said: "This is Folio." });
    expect(t.learned).toEqual(expect.arrayContaining([pair(A, FOLIO), pair(B, FOLIO)]));
    expect(t.learned.some((l) => l.partyMemberId === WREN.id)).toBe(false);
  });

  it("is told once: a pair already known is not reported again", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm."] });
    const t = table(m, [A, B], { acquainted: [pair(B)] });
    await t.speech.call("speak", { speaker_id: A, happening: "h", player_said: "I'm Wren." });
    expect(t.learned).toEqual([pair(A)]);
  });

  // Bug caught: a name heard early in the turn still hidden from the same character later in it.
  it("is told the name for the rest of the turn once heard, and a character that did not hear it is not", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm.", "SAYS: Hm."], Bren: ["SAYS: Hm."], Cole: ["SAYS: Hm."] });
    const t = table(m, [A, B, C]);
    await t.speech.call("speak", { speaker_id: A, happening: "h", player_said: "I'm Wren.", volume: "whisper", player_volume: "whisper", whispered_to: [B] });
    const before = m.requests.length;
    await t.speech.call("speak", { speaker_id: B, happening: "Wren waits." });
    await t.speech.call("speak", { speaker_id: C, happening: "Wren waits." });
    expect(sent(m, before)).toContain("Wren waits.");
    expect(sent(m, before + 1)).toContain("a halfling woman waits.");
  });
});
