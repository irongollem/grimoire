import { describe, expect, it, vi } from "vitest";
import { makeSpeechTools } from "./speak";
import { parseSpeakInput } from "./speakInput";
import { A, B, byCharacter, recorder, room } from "./speechTestKit";

const ALDA_LEADS = "Work you can offer:\n- The rats: Clear the cellar.";
const loadSpeaker = async (id: string) =>
  id === A ? { id: A, shownName: "Alda", profile: "Name: Alda", memories: "", leads: ALDA_LEADS }
  : id === B ? { id: B, shownName: "Bren", profile: "Name: Bren", memories: "" }
  : null;

describe("parseSpeakInput teach", () => {
  // Bug caught: a runaway teach filled a character's call and, filed as a memory, the memory table's own limit.
  it("refuses a teach over 300 characters", () => {
    expect(parseSpeakInput({ speaker_id: A, happening: "h", teach: "x".repeat(301) }).ok).toBe(false);
    expect(parseSpeakInput({ speaker_id: A, happening: "h", teach: "x".repeat(300) })).toMatchObject({ ok: true, value: { teach: "x".repeat(300) } });
  });
});

describe("speak with teach (#1419 story 4a)", () => {
  // Bug caught: the narrator wrote the character's words as `happening` because there was no way to hand it a fact.
  it("puts what the speaker is taught in the speaker's call, and in no listener's", async () => {
    const m = byCharacter({ Alda: ["SAYS: Follow the water.\nTO: player"], Bren: ["SAYS: -"] });
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: m.callModel, ...room(A, B) });
    // Said to nobody in particular, so Bren (a listener) is asked too.
    const got = await t.call("speak", { speaker_id: A, happening: "Wren asks the way.", teach: "The mill keys hang behind the Blue Door." });
    expect(got.isError).toBe(false);
    const callOf = (name: string) => JSON.stringify(m.requests.filter((r) => r.system.includes(`playing one character, ${name},`)));
    expect(callOf("Alda")).toContain("You also know: The mill keys hang behind the Blue Door.");
    expect(m.asked).toContain("Bren");
    expect(callOf("Bren")).not.toContain("Blue Door");
  });

  // Bug caught: the narrator's teach reached the memory ledger of a turn that was never kept, or never at all.
  it("is filed as an event memory of the speaker, and only when the speaker did or said something", async () => {
    const memories: unknown[] = [];
    const speaking = makeSpeechTools({ stored: [], loadSpeaker, callModel: recorder(["SAYS: Along the river."]).callModel, onRemember: (m) => memories.push(m) });
    await speaking.call("speak", { speaker_id: A, happening: "Wren asks.", teach: "The mill lies along the river road." });
    expect(memories).toEqual([{ characterId: A, kind: "event", body: "The mill lies along the river road." }]);

    const silent: unknown[] = [];
    const quiet = makeSpeechTools({ stored: [], loadSpeaker, callModel: recorder(["DOES: -\nSAYS: -"]).callModel, onRemember: (m) => silent.push(m) });
    expect((await quiet.call("speak", { speaker_id: A, happening: "Wren asks.", teach: "The mill lies along the river road." })).isError).toBe(true);
    expect(silent).toEqual([]);
  });

  // Bug caught: a campaign secret handed to a character through teach, which the happening check did not see.
  it("drops a teach that states a secret, and the character is called without it", async () => {
    const r = recorder(["SAYS: Hm."]);
    const memories: unknown[] = [];
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkTeach: async () => null, onRemember: (m) => memories.push(m) });
    const got = await t.call("speak", { speaker_id: A, happening: "Wren asks.", teach: "The Baron poisoned the well." });
    expect(got.isError).toBe(false);
    expect(JSON.stringify(r.requests[0])).not.toContain("poisoned");
    expect(memories).toEqual([]);
  });

  it("hands the speaker what the secret check kept, not what the narrator wrote", async () => {
    const r = recorder(["SAYS: Hm."]);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkTeach: async () => "The mill lies along the river road." });
    await t.call("speak", { speaker_id: A, happening: "h", teach: "The mill lies along the river road. The Baron poisoned the well." });
    expect(JSON.stringify(r.requests[0])).not.toContain("poisoned");
  });

  // Bug caught: a record-less speaker was "taught", which no ledger can hold and which would let a made-up voice know things.
  it("is refused for someone with no record, and nothing is called", async () => {
    const r = recorder(["SAYS: Hm."]);
    const checkTeach = vi.fn(async (s: string) => s);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel, checkTeach });
    const got = await t.call("speak", { speaker_name: "The sweeper", happening: "h", teach: "The mill lies along the river road." });
    expect(got.isError).toBe(true);
    expect(got.content).toContain("teach");
    expect(r.requests).toHaveLength(0);
  });

  it("tells a recorded character the work it offers", async () => {
    const r = recorder(["SAYS: Hm."]);
    const t = makeSpeechTools({ stored: [], loadSpeaker, callModel: r.callModel });
    await t.call("speak", { speaker_id: A, happening: "h" });
    expect(JSON.stringify(r.requests[0])).toContain("The rats: Clear the cellar.");
  });
});
