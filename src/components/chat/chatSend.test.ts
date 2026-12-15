import { describe, expect, it, vi } from "vitest";
import { sendChatLine, type ChatSendSteps } from "./chatSend";

function steps(overrides: Partial<ChatSendSteps> = {}) {
  return {
    mightBeAnswered: true,
    ensureAiNotice: vi.fn(async () => true),
    post: vi.fn(async () => "m1"),
    askCharacterReply: vi.fn(),
    ...overrides,
  };
}

describe("sendChatLine (#1437 l5)", () => {
  // A character's answer is generated text: the DM who chooses Not now must get no answer, and the line
  // stays in the composer rather than going out with nothing to say so.
  it("posts nothing and asks for no answer when the DM chooses Not now", async () => {
    const s = steps({ ensureAiNotice: vi.fn(async () => false) });
    await expect(sendChatLine(s)).resolves.toBe(false);
    expect(s.post).not.toHaveBeenCalled();
    expect(s.askCharacterReply).not.toHaveBeenCalled();
  });

  it("asks for the answer once the notice is acknowledged", async () => {
    const s = steps();
    await expect(sendChatLine(s)).resolves.toBe(true);
    expect(s.askCharacterReply).toHaveBeenCalledWith("m1");
  });

  // A table with no one played sends nothing to AI, so the notice has nothing to cover.
  it("does not ask the notice for a line no character could answer", async () => {
    const s = steps({ mightBeAnswered: false, ensureAiNotice: vi.fn(async () => false) });
    await expect(sendChatLine(s)).resolves.toBe(true);
    expect(s.ensureAiNotice).not.toHaveBeenCalled();
    expect(s.post).toHaveBeenCalled();
    expect(s.askCharacterReply).not.toHaveBeenCalled();
  });
});
