import { describe, expect, it } from "vitest";
import { ABOUT_MAX, alreadyRecorded, NAME_MAX, OFF_PREP_SENTENCE, offPrepDecision, parseIntroduction } from "./introduce";
import type { StoredTurn } from "./transcript";

describe("parseIntroduction", () => {
  it("takes a name and what is true of them, known to the player and not here unless said otherwise", () => {
    expect(parseIntroduction({ name: " Master Floret ", about: "Bought Rosie as a child on the Old Buy-Floor." })).toEqual({
      ok: true,
      value: { replaces: null, name: "Master Floret", about: "Bought Rosie as a child on the Old Buy-Floor.", occupation: null, here: false, known: true },
    });
  });

  // Bug caught: someone the narrator means to keep hidden shown to the player among the people they know.
  it("keeps a person hidden only when the narrator says so", () => {
    const hidden = parseIntroduction({ name: "The Buyer", about: "Watches the house.", known: false });
    expect(hidden.ok && hidden.value.known).toBe(false);
  });

  // Bug caught: a nameless or empty record written into the campaign.
  it.each([
    ["no name", { about: "Someone." }],
    ["a blank name", { name: "  ", about: "Someone." }],
    ["nothing about them", { name: "Floret" }],
    ["a name past its ceiling", { name: "x".repeat(NAME_MAX + 1), about: "Someone." }],
    ["a whole biography", { name: "Floret", about: "x".repeat(ABOUT_MAX + 1) }],
    ["here that is not a yes or no", { name: "Floret", about: "Someone.", here: "yes" }],
  ])("refuses %s", (_what, input) => {
    expect(parseIntroduction(input).ok).toBe(false);
  });
});

describe("alreadyRecorded", () => {
  const found = [{ id: "n1", shownName: "Master Floret" }, { id: "n2", shownName: "Floret the Younger" }];

  // Bug caught: a second Master Floret made every time the name comes up again.
  it("finds the record that carries the name, whatever the capitals", () => {
    expect(alreadyRecorded("master floret", found)).toEqual(found[0]);
  });

  // Bug caught: "Floret" refused because a longer name contains it, so a new person can never share part of a name.
  it("is not put off by a name that only contains it", () => {
    expect(alreadyRecorded("Floret", found)).toBeNull();
  });
});

describe("offPrepDecision (#1419 story 4b)", () => {
  const user = (seq: number, text: string): StoredTurn => ({ seq, role: "user", blocks: [{ type: "text", text, player: { kind: "say", text } }] });
  const result = (seq: number): StoredTurn => ({ seq, role: "user", blocks: [{ type: "tool_result", callId: "c", content: "ok", isError: false }] });
  const narrator = (seq: number, text: string): StoredTurn => ({ seq, role: "assistant", blocks: [{ type: "text", text }] });
  const decide = (stored: StoredTurn[], playerMessage = "I look around.", name = "Master Floret") => offPrepDecision({ name, stored, playerMessage });

  // Bug caught: the first invented person of a sitting got a record with no question to the player.
  it("refuses a new person before the player was asked, and tells the narrator what to say", () => {
    const decided = decide([user(1, "hello"), narrator(2, "Rain falls.")]);
    expect(decided.ok).toBe(false);
    expect(decided.ok ? "" : decided.error).toContain(OFF_PREP_SENTENCE);
  });

  // Bug caught: the question said in this very reply counted as answered, so asking and introducing happened together.
  it("refuses with the question asked but no message of the player's after it", () => {
    expect(decide([user(1, "hello"), narrator(2, OFF_PREP_SENTENCE)], "").ok).toBe(false);
  });

  // Bug caught: a tool result (a user row with no words) counted as the player's answer.
  it("does not take a tool result for the player's answer", () => {
    expect(decide([narrator(1, OFF_PREP_SENTENCE), result(2)], "").ok).toBe(false);
  });

  it("allows it once a stored message of the player's follows the question", () => {
    expect(decide([narrator(1, `Well. ${OFF_PREP_SENTENCE}`), user(2, "Yes.")], "").ok).toBe(true);
  });

  it("allows it when this turn's message is the player's answer to the question the last turn asked", () => {
    expect(decide([narrator(1, OFF_PREP_SENTENCE)], "Yes, go on.").ok).toBe(true);
  });

  // Bug caught: a player message BEFORE the question taken as the answer to it.
  it("does not take a message from before the question for the answer", () => {
    expect(decide([user(1, "Yes."), narrator(2, OFF_PREP_SENTENCE)], "").ok).toBe(false);
  });

  // Bug caught: a paraphrase of the question accepted, so the player was never asked the actual question.
  it("does not take a paraphrase for the question", () => {
    expect(decide([narrator(1, "You are wandering off the prepared material. Venture forth?"), user(2, "Yes.")], "").ok).toBe(false);
  });

  // Bug caught: a line break inside the question making the narrator's real question not match.
  it("finds the question when the narrator broke the line inside it", () => {
    expect(decide([narrator(1, OFF_PREP_SENTENCE.replace("; we", ";\nwe")), user(2, "Yes.")], "").ok).toBe(true);
  });

  // Bug caught: a person the player named themselves held behind the question.
  it.each([
    ["in this turn's message", [] as StoredTurn[], "I ask about master floret."],
    ["in an earlier message of the sitting", [user(1, "Master Floret trained me.")], "I look around."],
  ])("needs no question for a name the player used %s, in any case", (_where, stored, message) => {
    expect(decide(stored, message).ok).toBe(true);
  });

  // Bug caught: "Floret" inside "Floretta" taken as the player naming Master Floret.
  it("matches the name as whole words only", () => {
    expect(decide([user(1, "Floretta Master is here")], "hm", "Floret").ok).toBe(false);
    expect(decide([user(1, "Subfloret, here")], "hm", "Floret").ok).toBe(false);
    expect(decide([user(1, "Floret, here")], "hm", "Floret").ok).toBe(true);
  });

  // Bug caught: the exemption for one name opened the gate for every other invention.
  it("does not let one named person open the gate for another", () => {
    expect(decide([user(1, "Master Floret trained me.")], "hm", "Captain Vane").ok).toBe(false);
  });

  // Bug caught: the player's name in the narrator's text taken as the player having named them.
  it("ignores a name that only the narrator used", () => {
    expect(decide([narrator(1, "Master Floret waits.")], "hm").ok).toBe(false);
  });
});
