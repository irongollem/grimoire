import { describe, expect, it, vi } from "vitest";
import { CANON_STATES_MIN } from "./canonCheck";
import { happeningKept, NOTHING_PERCEIVED, PERCEIVED_MIN, teachKept } from "./happeningCheck";
import type { JudgeRequest, JudgeResult } from "../typesafe";

/** A judge answering "perceived" for sentence i with `perceived[i]` and the leak question with `leaks[i]` (secret 0). */
function judging(perceived: Array<number | null>, leaks: Array<number | null> = []) {
  const requests: JudgeRequest[] = [];
  const judge = async (request: JudgeRequest): Promise<JudgeResult> => {
    requests.push(request);
    const answers: JudgeResult["answers"] = {};
    perceived.forEach((noul, i) => {
      if (noul !== null) answers[`p${i}`] = { type: "noul", noul };
    });
    leaks.forEach((noul, i) => {
      if (noul !== null) answers[`leak_${i}_0`] = { type: "noul", noul };
    });
    return { model: "jev-1", inputTokens: 1, answers };
  };
  return { judge, requests };
}

const TWO = "Wren holds out a copper coin. Honeycomb knows Chicory has been her companion for years.";

describe("happeningKept", () => {
  // Bug caught (blind test, 3 Dec 2026): the narrator told a character what it remembers, so it answered from the
  // narrator's idea of it; and the boundary off by one.
  it("leaves out a sentence judged under the line and keeps one at it", async () => {
    const j = judging([PERCEIVED_MIN, PERCEIVED_MIN - 0.01]);
    const onDropped = vi.fn();
    expect(await happeningKept({ happening: TWO, secrets: [], judge: j.judge, onDropped })).toBe("Wren holds out a copper coin.");
    expect(onDropped).toHaveBeenCalledWith({ inner: 1, secret: 0 });
  });

  // Bug caught: a campaign secret handed to a character it was never given to, though the sentence reads as perceived.
  it("leaves out a sentence that states a secret, however perceivable", async () => {
    const j = judging([0.99, 0.99], [CANON_STATES_MIN, 0.1]);
    expect(await happeningKept({ happening: "The Baron poisoned the well. Rain falls.", secrets: ["The Baron poisoned the well"], judge: j.judge })).toBe("Rain falls.");
  });

  // Bug caught: a character told an empty happening (its call refuses one) when every sentence was left out.
  it("tells the character only that something happens when every sentence is left out", async () => {
    const j = judging([0.1, 0.1]);
    expect(await happeningKept({ happening: TWO, secrets: [], judge: j.judge })).toBe(NOTHING_PERCEIVED);
  });

  // Bug caught: a missing answer read as "not perceived", stripping what the character should hear.
  it("keeps a sentence with no answer, and returns the text untouched when nothing is left out", async () => {
    const text = "Wren speaks.\nRain falls.";
    const j = judging([null, 0.9]);
    expect(await happeningKept({ happening: text, secrets: [], judge: j.judge })).toBe(text);
  });

  // Bug caught: secret questions sent with no secrets (empty state the judge must answer), or the secrets left out
  // of the state the leak question points at.
  it("asks a leak question per secret only when there are secrets", async () => {
    const none = judging([0.9]);
    await happeningKept({ happening: "Rain falls.", secrets: [], judge: none.judge });
    expect(Object.keys(none.requests[0].questions)).toEqual(["p0"]);
    const one = judging([0.9]);
    await happeningKept({ happening: "Rain falls.", secrets: ["S"], judge: one.judge });
    expect(Object.keys(one.requests[0].questions).sort()).toEqual(["leak_0_0", "p0"]);
    expect(one.requests[0].state).toMatchObject({ secrets: ["S"] });
  });
});

describe("teachKept (#1419 story 4a)", () => {
  const secretJudge = (leaks: Array<number | null>) => async (): Promise<JudgeResult> => {
    const answers: JudgeResult["answers"] = {};
    leaks.forEach((noul, i) => {
      if (noul !== null) answers[`leak_${i}_0`] = { type: "noul", noul };
    });
    return { model: "jev-1", inputTokens: 1, answers };
  };

  // Bug caught: a campaign secret handed to a character through `teach`, which is never held to "perceives".
  it("leaves out a sentence that states a secret and keeps the rest, counting what it left out", async () => {
    const onDropped = vi.fn();
    const kept = await teachKept({ teach: "The mill is by the river. The Baron poisoned the well.", secrets: ["The Baron poisoned the well"], judge: secretJudge([0.1, CANON_STATES_MIN]), onDropped });
    expect(kept).toBe("The mill is by the river.");
    expect(onDropped).toHaveBeenCalledWith(1);
  });

  it("gives null when every sentence states a secret", async () => {
    expect(await teachKept({ teach: "The Baron poisoned the well.", secrets: ["x"], judge: secretJudge([0.99]) })).toBeNull();
  });

  // Bug caught: the inner-life question was applied to teach, so a fact the character "knows" was dropped as not perceived.
  it("does not hold what a character is taught to what it can perceive, and returns the text untouched when nothing is left out", async () => {
    const teach = "Floss knows the way to the mill.";
    expect(await teachKept({ teach, secrets: ["x"], judge: secretJudge([0.1]) })).toBe(teach);
  });

  it("asks the judge nothing when the campaign has no secrets", async () => {
    const judge = vi.fn(secretJudge([]));
    expect(await teachKept({ teach: "A fact.", secrets: [], judge })).toBe("A fact.");
    expect(judge).not.toHaveBeenCalled();
  });
});
