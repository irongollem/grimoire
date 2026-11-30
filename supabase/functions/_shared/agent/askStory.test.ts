import { describe, expect, it } from "vitest";
import { INTERVIEW_TURN_MESSAGE } from "./askContract.ts";
import { storyNotes, writeStory } from "./askStory.ts";
import type { AgentMessage, CallModel } from "./types.ts";

const usage = { provider: "openai", model: "m", inputTokens: 0, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
const answering = (text: string): CallModel => async () => ({ blocks: [{ type: "text", text }], stop: "end", usage });

describe("storyNotes", () => {
  // Bug caught: a short answer left without the pressed question it answers, or a record the Familiar read told as the DM's.
  it("keeps what the DM typed and was asked, and nothing a tool said", () => {
    const history: AgentMessage[] = [
      { role: "user", blocks: [{ type: "text", text: " light went out " }] },
      { role: "assistant", blocks: [{ type: "tool_call", id: "a", name: "search", input: { query: "light" } }, { type: "tool_call", id: "b", name: "ask_choice", input: { question: "Who did it?", choices: [] } }] },
      { role: "user", blocks: [{ type: "tool_result", callId: "a", content: "the old record", isError: false }] },
    ];
    expect(storyNotes(history, "the keeper")).toBe("DM: light went out\nQuestion: Who did it?\nDM: the keeper");
  });

  // Bug caught: "What does the widow suspect about the harbourmaster?", never answered, told as what she suspects.
  it("leaves out the question the DM answered with the button, and the button's words", () => {
    const asked: AgentMessage[] = [
      { role: "assistant", blocks: [{ type: "text", text: "Who did it?" }] },
      { role: "user", blocks: [{ type: "text", text: "the keeper" }] },
      { role: "assistant", blocks: [{ type: "text", text: "Why does the widow blame the harbourmaster?" }] },
    ];
    expect(storyNotes(asked, INTERVIEW_TURN_MESSAGE)).toBe("Question: Who did it?\nDM: the keeper");
  });
});

describe("writeStory", () => {
  // Bug caught: an empty answer put on a card, or code passed off as a story for the price of a routed turn.
  it.each(["", "  \n ", "```python\nimport os\nprint(os.getcwd())\n```"])("gives no story for %j", async (text) => {
    expect(await writeStory({ callModel: answering(text), history: [], message: "x", canon: [] })).toEqual({ story: null, usage });
  });
});
