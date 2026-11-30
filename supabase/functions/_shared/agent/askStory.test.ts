import { describe, expect, it, vi } from "vitest";
import { INTERVIEW_TURN_MESSAGE } from "./askContract.ts";
import { storyNotes, writeStory } from "./askStory.ts";
import type { AgentMessage, CallModel } from "./types.ts";

const usage = { provider: "openai", model: "m", inputTokens: 0, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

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
  const step = (text: string, stop: "end" | "max_tokens" = "end") => ({ blocks: [{ type: "text" as const, text }], stop, usage });
  const asking = (...answers: (ReturnType<typeof step> | Error)[]) => {
    const seen: string[] = [];
    const callModel: CallModel = async (r) => {
      seen.push(JSON.stringify(r.messages));
      const next = answers.shift();
      if (next === undefined || next instanceof Error) throw next ?? new Error("asked once too often");
      return next;
    };
    return { seen, callModel };
  };

  // Bug caught: an empty answer put on a card, or code passed off as a story for the price of a routed turn.
  it.each(["", "  \n ", "```python\nimport os\nprint(os.getcwd())\n```"])("gives no story for %j", async (text) => {
    const { callModel } = asking(step("Brenna hides."), step(text));
    expect((await writeStory({ callModel, history: [], message: "x", canon: [] })).story).toBeNull();
  });

  // Bug caught: the writer shown the notes, which tells what the DM took back as a denial ("she has not died").
  it("writes from the settled facts and the canon, and never sees the notes", async () => {
    const { seen, callModel } = asking(step("Brenna hides in the bog."), step("The bog keeps Brenna."));
    expect(await writeStory({ callModel, history: [], message: "brenna died, no wait shes hiding", canon: ["No wind blows."] })).toEqual({ story: "The bog keeps Brenna.", usage: [usage, usage] });
    expect(seen[0]).toContain("no wait");
    expect(seen[1]).toContain("Brenna hides in the bog.");
    expect(seen[1]).toContain("No wind blows.");
    expect(seen[1]).not.toContain("died");
  });

  // Bug caught: a story written from half the facts, or from none, with the DM none the wiser.
  it.each([step("Brenna hides", "max_tokens"), step(" ")])("writes nothing when the facts are not whole", async (facts) => {
    const { seen, callModel } = asking(facts, step("A story."));
    expect(await writeStory({ callModel, history: [], message: "x", canon: [] })).toEqual({ story: null, usage: [usage] });
    expect(seen).toHaveLength(1);
  });

  // Bug caught: the first call's tokens unmetered when the second one fails.
  it("keeps the usage of the call that answered", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { callModel } = asking(step("Brenna hides."), new Error("503"));
    expect(await writeStory({ callModel, history: [], message: "x", canon: [] })).toEqual({ story: null, usage: [usage] });
    quiet.mockRestore();
  });
});
