import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RollResult } from "@/lib/dice/dice";

const sendRoll = vi.fn<(result: RollResult) => Promise<void>>();
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/lib/dice/diceAudio", () => ({
  getDiceAudioEnabled: () => false,
  setDiceAudioEnabled: vi.fn(),
  getDiceMode: () => "tool",
  setDiceModePref: vi.fn(),
  playDiceRollSound: vi.fn(),
}));

import { nextRollMode, setNextRollMode } from "./useNextRollMode";
import { useDicePrefs } from "./useDicePrefs";
import { usePromptedRoll } from "./usePromptedRoll";

/** rollDie(sides) = floor(random * sides) + 1, so 0 rolls a 1 and 0.99 the top face. */
function queue(...values: number[]) {
  const spy = vi.spyOn(Math, "random");
  for (const v of values) spy.mockReturnValueOnce(v);
}

describe("promptRoll", () => {
  beforeEach(() => {
    sendRoll.mockResolvedValue(undefined);
    useDicePrefs().setDiceMode("tool");
    setNextRollMode("normal");
  });
  afterEach(() => vi.restoreAllMocks());

  it("rolls at once when there is nothing to ask", async () => {
    const { promptRoll, pending } = usePromptedRoll();
    queue(0.5);
    const r = await promptRoll({ counts: { 20: 1 }, modifier: 2, label: "Check" });
    expect(pending.value).toBeNull();
    expect(r?.total).toBe(13);
  });

  it("combines every source once: one advantage and one disadvantage stay a straight roll when advantage is picked too", async () => {
    // A pairwise fold decided the two sources, then let the pick flip the result to advantage.
    setNextRollMode("advantage");
    const { promptRoll } = usePromptedRoll();
    queue(0.5, 0.99);
    const r = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", modes: ["advantage", "disadvantage"] });
    // Advantage x2 against disadvantage x1 still cancels: a single d20.
    expect(r?.breakdown).toHaveLength(1);
    expect(r?.label).toBe("Check");
  });

  it("takes the pick and puts it back to normal", async () => {
    setNextRollMode("advantage");
    const { promptRoll } = usePromptedRoll();
    queue(0, 0.99);
    const r = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check" });
    expect(r?.breakdown).toHaveLength(2);
    expect(nextRollMode.value).toBe("normal");
  });

  it("asks first when it has offers, and rolls only after Roll", async () => {
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const spy = vi.spyOn(Math, "random");
    const promise = promptRoll({
      counts: { 20: 1 },
      modifier: 0,
      label: "Save",
      offers: [{ id: "brave", label: "Brave", mode: "advantage" }],
    });
    expect(pending.value?.physical).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    queue(0, 0.99);
    answerRollPrompt({ accepted: ["brave"] });
    const r = await promise;
    expect(r?.breakdown).toHaveLength(2);
    expect(r?.label).toBe("Save (Adv)");
  });

  // Bug caught: a death save or a craft, which post to the chat by themselves, dropped what the player could have ticked.
  it("offers on a silent roll too, and posts nothing", async () => {
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "x", silent: true, offers: [{ id: "a", label: "A", modifier: 9 }] });
    expect(pending.value?.offers).toHaveLength(1);
    queue(0.5);
    answerRollPrompt({ accepted: ["a"] });
    expect((await promise)?.modifier).toBe(9);
  });

  it("returns null and gives the pick back when the prompt is cancelled", async () => {
    // Without the restore a player who picked Advantage and backed out lost it silently.
    setNextRollMode("advantage");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "x", offers: [{ id: "a", label: "A" }] });
    expect(nextRollMode.value).toBe("normal");
    answerRollPrompt(null);
    expect(await promise).toBeNull();
    expect(nextRollMode.value).toBe("advantage");
    expect(sendRoll).not.toHaveBeenCalled();
  });

  it("does not hand a pick back that this roll never took", async () => {
    // A damage roll never takes the pick, so cancelling it must not overwrite a pick made since.
    setNextRollMode("advantage");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ counts: { 6: 1 }, modifier: 0, label: "Dmg", isDamage: true, offers: [{ id: "a", label: "A" }] });
    setNextRollMode("disadvantage");
    answerRollPrompt(null);
    await promise;
    expect(nextRollMode.value).toBe("disadvantage");
  });

  it("scores a physical roll with the ticked offer's mode and the bonus die faces", async () => {
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({
      counts: { 20: 1 },
      modifier: 1,
      label: "Check",
      bonusDice: ["1d4"],
      offers: [{ id: "brave", label: "Brave", mode: "advantage" }],
      reasons: ["Disadvantage: Poisoned"],
    });
    expect(pending.value?.reasons).toEqual(["Disadvantage: Poisoned"]);
    answerRollPrompt({ accepted: ["brave"], faces: { 20: [5, 17] }, bonusFaces: [3] });
    const r = await promise;
    expect(r).toMatchObject({ total: 17 + 1 + 3, manual: true });
  });

  // Bug: the range was dropped between the caller and the scorer, so a Champion's 19 never showed as a critical.
  it("passes a critical range to a digital roll and to a typed-in one", async () => {
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    queue(0.9); // d20 -> 19
    const digital = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Attack", critFrom: 19 });
    expect(digital?.isCrit).toBe(true);
    queue(0.9);
    expect((await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Attack" }))?.isCrit).toBe(false);

    useDicePrefs().setDiceMode("physical");
    const promise = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Attack", critFrom: 19 });
    expect(pending.value).not.toBeNull();
    answerRollPrompt({ accepted: [], faces: { 20: [19] } });
    expect((await promise)?.isCrit).toBe(true);
  });

  it("applies a floor to the natural d20 and adds the bonus die digitally", async () => {
    const { promptRoll } = usePromptedRoll();
    queue(0.1, 0.99); // d20 -> 3, d4 -> 4
    const r = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", floor: 10, bonusDice: ["1d4"] });
    expect(r?.total).toBe(14);
    expect(r?.isFumble).toBe(false);
  });

  it("never sends reasons to chat or stores them on the roll", async () => {
    // A DM's reason ("Disadvantage: Hidden foe") could tell players something.
    const { promptRoll } = usePromptedRoll();
    queue(0.5);
    const r = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", reasons: ["Why"] });
    expect(r).not.toHaveProperty("reasons");
    expect(sendRoll.mock.calls[0][0]).not.toHaveProperty("reasons");
  });

  it("cancels an open prompt when another roll asks, so the first never hangs and gets its pick back", async () => {
    setNextRollMode("advantage");
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const first = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "one", offers: [{ id: "a", label: "A" }] });
    const second = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "two", offers: [{ id: "a", label: "A" }] });
    expect(await first).toBeNull();
    expect(pending.value?.label).toBe("two");
    // The pick the first took went back, and the second roll (which replaced it) took it in turn.
    expect(nextRollMode.value).toBe("normal");
    answerRollPrompt({ accepted: [] });
    queue(0.5, 0.5);
    expect((await second)?.breakdown).toHaveLength(2);
  });

  // Bug caught: the new roll took the player's pick before cancelling the open prompt, whose cancel then restored the
  // OLD pick over it, so the pick the second roll used came back for a later roll.
  it("cancels the open prompt before taking the pick, so a pick is used once", async () => {
    setNextRollMode("advantage");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const first = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "one", offers: [{ id: "a", label: "A" }] });
    const second = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "two", offers: [{ id: "a", label: "A" }] });
    expect(await first).toBeNull();
    expect(nextRollMode.value).toBe("normal");
    queue(0, 0.99);
    answerRollPrompt({ accepted: [] });
    expect((await second)?.breakdown).toHaveLength(2);
    expect(nextRollMode.value).toBe("normal");
  });

  // Bug caught: the dice mode was judged by a value read apart from the prompt, so changing the preference while a
  // prompt was open could throw ("answered without faces") and lose the pick.
  it("judges the roll by the mode its prompt was shown with when the preference changes meanwhile", async () => {
    setNextRollMode("advantage");
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "x", offers: [{ id: "a", label: "A" }] });
    expect(pending.value?.physical).toBe(false);
    useDicePrefs().setDiceMode("physical");
    queue(0, 0.99);
    answerRollPrompt({ accepted: [] });
    const r = await promise;
    expect(r?.manual).toBeUndefined();
    expect(r?.breakdown).toHaveLength(2);
    expect(nextRollMode.value).toBe("normal");
  });

  // Bug caught: a roll that failed after taking the pick kept it, so the player's Advantage vanished with nothing rolled.
  it("gives the pick back when the roll throws", async () => {
    setNextRollMode("advantage");
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "x" });
    answerRollPrompt({ accepted: [] });
    await expect(promise).rejects.toThrow("without faces");
    expect(nextRollMode.value).toBe("advantage");
  });

  it("adds the flat part of a bonus term to the modifier", async () => {
    const { promptRoll } = usePromptedRoll();
    queue(0.5, 0);
    const r = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", bonusDice: ["1d4+2"] });
    expect(r?.total).toBe(11 + 1 + 2);
  });
});
