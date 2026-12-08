import { describe, expect, it, vi } from "vitest";
import { makeSpeechTools } from "./speak";
import { A, B, byCharacter, recorder, room } from "./speechTestKit";

// Seen live (7 Dec 2026): Floss pointed the party to "the rim towns", a place the campaign does not have. Characters
// never invent places or people (#1419 story 4a): a name the world does not have is held, the character asked again.
const loadSpeaker = async (id: string) =>
  id === A ? { id: A, shownName: "Alda", profile: "Name: Alda", memories: "She heard of Saltmarsh once." }
  : id === B ? { id: B, shownName: "Bren", profile: "Name: Bren", memories: "" }
  : null;
const wren = { id: "p1", name: "Wren", pronouns: "she/her", species: "halfling" };

const asks = (r: ReturnType<typeof recorder>) => r.requests.length;

describe("the hold on names a character does not know", () => {
  it("asks the character again once, naming what it named, and shows the second answer", async () => {
    const r = recorder(["SAYS: Try the rim towns, friend.", "SAYS: I know of no such work, friend."]);
    const checkNames = vi.fn(async (said: string) => (said.includes("rim towns") ? ["rim towns"] : []));
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkNames });
    const got = await t.call("speak", { speaker_id: A, happening: "Wren asks where work is." });
    expect(asks(r)).toBe(2);
    expect(JSON.stringify(r.requests[1])).toContain("You named rim towns, which you do not know of. Say it again without naming people or places you do not know.");
    expect(got.lines?.find((l) => l.kind === "spoken")?.text).toBe("I know of no such work, friend.");
    // Billed like any character call: both calls' usage comes back.
    expect(got.usage).toHaveLength(2);
  });

  // Bug caught: a character that kept naming the place was shown naming it, or lost its whole line for one sentence.
  it("cuts the sentences that still name it when the second answer persists, and keeps the rest", async () => {
    const r = recorder(["SAYS: The rim towns pay well.", "SAYS: The rim towns pay well. The road is long."]);
    const checkNames = async (said: string) => (said.includes("rim towns") ? ["rim towns"] : []);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkNames });
    const got = await t.call("speak", { speaker_id: A, happening: "h" });
    expect(asks(r)).toBe(2);
    expect(got.lines?.find((l) => l.kind === "spoken")?.text).toBe("The road is long.");
  });

  it("says the character neither says nor does anything new when every sentence is cut", async () => {
    const r = recorder(["SAYS: The rim towns pay well.", "SAYS: The rim towns it is."]);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkNames: async (s) => (s.includes("rim towns") ? ["rim towns"] : []) });
    const got = await t.call("speak", { speaker_id: A, happening: "h" });
    expect(got.isError).toBe(true);
    expect(got.content).toContain("neither says nor does anything new");
    expect(got.usage).toHaveLength(2);
  });

  // Bug caught: a line was held, and asked about, for nothing when no name was invented.
  it("asks once, and does not ask again, when nothing is judged invented", async () => {
    const r = recorder(["SAYS: Take the river road."]);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkNames: async () => [] });
    const got = await t.call("speak", { speaker_id: A, happening: "h" });
    expect(asks(r)).toBe(1);
    expect(got.lines?.find((l) => l.kind === "spoken")?.text).toBe("Take the river road.");
  });

  // Bug caught: the party's names and names the character itself heard were judged inventions, so a character could not
  // say "Wren" or "Saltmarsh", which is in its own memories.
  it("excepts the party's names and what the character was told", async () => {
    const checkNames = vi.fn(async (_said: string, _except: readonly string[]) => [] as string[]);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: recorder(["SAYS: Wren, Saltmarsh is far and Rimtown is farther."]).callModel, checkNames, party: [wren] });
    await t.call("speak", { speaker_id: A, happening: "h" });
    const except = checkNames.mock.calls[0][1];
    expect(except).toContain("Wren");
    expect(except).toContain("a halfling woman");
    expect(except).toContain("Saltmarsh");
    expect(except).not.toContain("Rimtown");
  });

  // Bug caught: a judge that was down or slow stopped the line from being shown at all.
  it("shows the line as it is when the check throws or has nothing", async () => {
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: recorder(["SAYS: Try the rim towns."]).callModel, checkNames: async () => { throw new Error("down"); } });
    const got = await t.call("speak", { speaker_id: A, happening: "h" });
    expect(got.isError).toBe(false);
    expect(got.lines?.find((l) => l.kind === "spoken")?.text).toBe("Try the rim towns.");
  });

  it("holds a listener who speaks up as well", async () => {
    const m = byCharacter({ Alda: ["SAYS: Hm.\nTO: everyone"], Bren: ["SAYS: Ask in Rimtown.\nWANT: 5", "SAYS: I know nothing of that.\nWANT: 5"] });
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: m.callModel, checkNames: async (s) => (s.includes("Rimtown") ? ["Rimtown"] : []), ...room(A, B) });
    const got = await t.call("speak", { speaker_id: A, happening: "h" });
    const bren = got.lines?.filter((l) => l.kind === "spoken" && l.speaker.name === "Bren");
    expect(bren?.map((l) => l.text)).toEqual(["I know nothing of that."]);
  });
});
