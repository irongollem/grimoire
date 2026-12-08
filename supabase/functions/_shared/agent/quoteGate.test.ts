import { describe, expect, it } from "vitest";
import { cutSpeech, findQuotedSpans, speechSpans, stepStream } from "./quoteGate";

// Decisions of #1419 story 5 (app convention: a quote is a character's words only when it reads as speech).

describe("findQuotedSpans", () => {
  it.each([
    ['straight pair', 'He said "come here now" twice.', "come here now"],
    ["curly pair", "He said “come here now” twice.", "come here now"],
    ["German pair", "He said „come here now“ twice.", "come here now"],
    ["guillemets", "He said «come here now» twice.", "come here now"],
  ])("finds a %s", (_name, text, inner) => {
    expect(findQuotedSpans(text).map((s) => s.inner)).toEqual([inner]);
  });

  it("never takes an apostrophe or a single quote for a quotation (a bug that cut every possessive)", () => {
    expect(findQuotedSpans("The innkeeper's 'special' brew, and Bram's cup of it.")).toEqual([]);
  });

  it("takes a straight quote after a digit for an inch mark, so a 6\" blade opens no span", () => {
    expect(findQuotedSpans('The man draws a 6" blade and steps toward the door, slowly.')).toEqual([]);
    expect(speechSpans('A 10\' 6" pole, and then more words follow it.', "x")).toEqual([]);
  });

  it("reports where a span starts and ends, so the text before it can be kept", () => {
    const [span] = findQuotedSpans('She turns. "Go." She waits.');
    expect(span.start).toBe(11);
    expect('She turns. "Go." She waits.'.slice(span.start, span.end)).toBe('"Go."');
  });

  it("counts a quote the model never closed (a reply cut off mid-speech) as a span to the end", () => {
    expect(findQuotedSpans('He growls, "you will not leave this')).toEqual([
      { start: 11, end: 35, inner: "you will not leave this" },
    ]);
  });
});

describe("speechSpans", () => {
  it("lets a short name in quotes pass: three words and no punctuation is a label", () => {
    expect(speechSpans('You enter "The Gilded Goose" and sit.', "I go in")).toEqual([]);
  });

  it("calls four words in quotes speech even with no punctuation (the word-count edge)", () => {
    expect(speechSpans('He mutters "not a chance mate" and goes.', "x")).toHaveLength(1);
  });

  it("calls two words with sentence punctuation speech", () => {
    expect(speechSpans('She whispers "Run, now" and is gone.', "x")).toHaveLength(1);
  });

  it("lets the narrator echo the player: a quote of the player's own words is not invented speech", () => {
    expect(speechSpans('You say "Open the door, please." and wait.', "open the   DOOR, please.")).toEqual([]);
  });

  it("still catches a quote that merely resembles the player's message but says more", () => {
    expect(speechSpans('"Open the door, please, and bring the lamp."', "Open the door, please.")).toHaveLength(1);
  });
});

describe("cutSpeech", () => {
  const cut = (text: string) => cutSpeech(text, speechSpans(text, ""));

  it("removes the sentence that holds the quote and keeps its neighbours", () => {
    expect(cut('The cellar is cold. Honeycomb says, "Not a step further, stranger." Rain falls.')).toBe(
      "The cellar is cold. Rain falls.",
    );
  });

  it("takes a quoted line of several sentences whole: a stop inside the quote does not end the sentence", () => {
    expect(cut('Before. He says "Leave. Now. Go." and turns away. After.')).toBe("Before. After.");
  });

  it("treats a line break as the end of a sentence, so a quote alone on its line goes alone", () => {
    expect(cut('Kept above.\n"Get out of my cellar, thief!"\nKept below.')).toBe("Kept above.\nKept below.");
  });

  it("leaves text with no speech exactly as it was", () => {
    expect(cut('You see "The Gilded Goose". It is shut.')).toBe('You see "The Gilded Goose". It is shut.');
  });
});

describe("stepStream", () => {
  const run = (holdAll: boolean, deltas: string[], shown?: string) => {
    const out: string[] = [];
    const s = stepStream((d) => out.push(d), holdAll);
    for (const d of deltas) s.onText(d);
    if (shown !== undefined) s.release(shown);
    return out;
  };

  it("streams up to the opening quote and holds from it, inside a delta too", () => {
    expect(run(false, ["The rain ", 'falls. He says "Go', " away now.", '" Then.'])).toEqual(["The rain ", "falls. He says "]);
  });

  it("sends the held rest when the gate lets the text stand", () => {
    const text = 'The rain falls. You see "The Goose" there.';
    expect(run(false, ['The rain falls. You see "The', ' Goose" there.'], text).join("")).toBe(text);
  });

  it("sends only the kept prefix when the gate cut the step short", () => {
    expect(run(false, ["Before. ", '"Go away now."'], "Before. ").join("")).toBe("Before. ");
  });

  it("holds everything from the first word when told to, and sends nothing that was not released", () => {
    expect(run(true, ["Plain words."])).toEqual([]);
    expect(run(true, ["Plain words."], "Plain words.")).toEqual(["Plain words."]);
  });

  it("sends nothing on release when nothing was held (no double send of streamed text)", () => {
    expect(run(false, ["All of it."], "All of it.")).toEqual(["All of it."]);
  });
});
